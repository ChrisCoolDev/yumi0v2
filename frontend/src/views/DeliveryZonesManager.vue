<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-xl font-bold text-slate-900 flex items-center gap-2">
          <router-link to="/" class="text-slate-400 hover:text-slate-600">
            <ArrowLeft class="w-5 h-5" />
          </router-link>
          Zones de Livraison
        </h1>
        <p class="text-sm text-slate-500 mt-1">Gérez les quartiers, secteurs et prix de livraison.</p>
      </div>
      <button 
        @click="openModal()" 
        class="bg-[#2d9978] text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-[#237a60] transition-colors flex items-center gap-2"
      >
        <Plus class="w-4 h-4" /> Ajouter un secteur
      </button>
    </div>

    <!-- Grouped Table -->
    <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div v-if="loading" class="p-12 flex justify-center">
        <Loader2 class="w-8 h-8 animate-spin text-slate-300" />
      </div>
      <div v-else-if="groupedZones.length === 0" class="p-12 text-center text-slate-500 text-sm">
        Aucune zone configurée.
      </div>
      <div v-else>
        <div v-for="group in groupedZones" :key="group.quarter" class="border-b border-slate-100 last:border-0">
          <div class="bg-slate-50 px-4 py-3 font-medium text-slate-800 border-b border-slate-100 flex items-center gap-2">
            <MapPin class="w-4 h-4 text-slate-400" />
            {{ group.quarter }}
          </div>
          <table class="w-full text-left text-sm">
            <tbody>
              <tr v-for="zone in group.zones" :key="zone.id" class="border-b border-slate-50 last:border-0 hover:bg-slate-50/50">
                <td class="px-4 py-3 text-slate-700 w-1/2">{{ zone.name }}</td>
                <td class="px-4 py-3 text-slate-900 font-medium">{{ zone.price }} FCFA</td>
                <td class="px-4 py-3">
                  <span 
                    class="px-2 py-1 text-[11px] rounded-full font-medium"
                    :class="zone.is_active ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-500'"
                  >
                    {{ zone.is_active ? 'Actif' : 'Inactif' }}
                  </span>
                </td>
                <td class="px-4 py-3 text-right">
                  <div class="flex items-center justify-end gap-2">
                    <button @click="openModal(zone)" class="text-slate-400 hover:text-brand transition-colors p-1">
                      <Edit2 class="w-4 h-4" />
                    </button>
                    <button @click="deleteZone(zone)" class="text-slate-400 hover:text-red-500 transition-colors p-1">
                      <Trash2 class="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Modal -->
    <div v-if="showModal" class="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
        <div class="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="font-semibold text-slate-900">{{ editingZone ? 'Modifier le secteur' : 'Nouveau secteur' }}</h3>
          <button @click="closeModal" class="text-slate-400 hover:text-slate-600">
            <X class="w-5 h-5" />
          </button>
        </div>
        <form @submit.prevent="saveZone" class="p-6 space-y-4">
          <FormGroup 
            label="Grand Quartier" 
            v-model="form.quarter" 
            placeholder="Ex: Akwa, Bonanjo, Deido..." 
            required 
          />
          <FormGroup 
            label="Secteur / Repère" 
            v-model="form.name" 
            placeholder="Ex: Ancien Dalip, Rue des écoles..." 
            required 
          />
          <FormGroup 
            label="Frais de livraison (FCFA)" 
            v-model.number="form.price" 
            type="number"
            placeholder="Ex: 500" 
            required 
          />
          <div class="flex items-center gap-2 pt-2">
            <input type="checkbox" id="is_active" v-model="form.is_active" class="rounded border-slate-300 text-brand focus:ring-brand">
            <label for="is_active" class="text-sm text-slate-700">Secteur actif (disponible pour les clients)</label>
          </div>
          
          <div class="pt-4 flex items-center gap-3 justify-end">
            <button type="button" @click="closeModal" class="px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 rounded-lg">Annuler</button>
            <button type="submit" :disabled="saving" class="px-4 py-2 text-sm text-white bg-brand hover:bg-brand-dark rounded-lg flex items-center gap-2">
              <Loader2 v-if="saving" class="w-4 h-4 animate-spin" />
              Enregistrer
            </button>
          </div>
        </form>
      </div>
    </div>

  </div>
</template>

<script setup>
import { ref, onMounted, computed, inject } from 'vue';
import { useRoute } from 'vue-router';
import { ArrowLeft, Plus, Edit2, Trash2, Loader2, X, MapPin } from 'lucide-vue-next';
import FormGroup from '../components/FormGroup.vue';

const route = useRoute();
const confirm = inject('confirm');

const zones = ref([]);
const loading = ref(true);
const showModal = ref(false);
const saving = ref(false);
const editingZone = ref(null);

const form = ref({
  quarter: '',
  name: '',
  price: 0,
  is_active: true
});

const groupedZones = computed(() => {
  const groups = {};
  zones.value.forEach(z => {
    const q = z.quarter || 'Général';
    if (!groups[q]) groups[q] = [];
    groups[q].push(z);
  });
  return Object.keys(groups).sort().map(q => ({
    quarter: q,
    zones: groups[q]
  }));
});

const fetchZones = async () => {
  loading.value = true;
  try {
    const res = await fetch(`/api/admin/merchants/${route.params.slug}/zones`);
    if (!res.ok) throw new Error('Erreur de chargement');
    zones.value = await res.json();
  } catch (e) {
    console.error(e);
  } finally {
    loading.value = false;
  }
};

const openModal = (zone = null) => {
  editingZone.value = zone;
  if (zone) {
    form.value = { ...zone };
  } else {
    form.value = {
      quarter: '',
      name: '',
      price: 500,
      is_active: true
    };
  }
  showModal.value = true;
};

const closeModal = () => {
  showModal.value = false;
  editingZone.value = null;
};

const saveZone = async () => {
  saving.value = true;
  try {
    const url = editingZone.value 
      ? `/api/admin/merchants/${route.params.slug}/zones/${editingZone.value.id}`
      : `/api/admin/merchants/${route.params.slug}/zones`;
      
    const res = await fetch(url, {
      method: editingZone.value ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form.value)
    });
    
    if (res.ok) {
      await fetchZones();
      closeModal();
    }
  } catch (e) {
    console.error(e);
  } finally {
    saving.value = false;
  }
};

const deleteZone = async (zone) => {
  const ok = await confirm({
    title: 'Supprimer',
    message: `Voulez-vous vraiment supprimer le secteur "${zone.name}" ?`,
    confirmText: 'Supprimer',
    variant: 'danger'
  });
  
  if (ok) {
    try {
      await fetch(`/api/admin/merchants/${route.params.slug}/zones/${zone.id}`, { method: 'DELETE' });
      await fetchZones();
    } catch (e) {
      console.error(e);
    }
  }
};

onMounted(fetchZones);
</script>
