<template>
  <div class="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
    <div class="sm:mx-auto sm:w-full sm:max-w-md">
      <h2 class="mt-6 text-center text-3xl font-bold tracking-tight text-slate-900">
        Connexion NotchPay
      </h2>
      <p class="mt-2 text-center text-sm text-slate-600">
        Dernière étape pour finaliser votre boutique WhatsApp.
      </p>
    </div>

    <div class="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
      <div class="bg-white py-8 px-4 shadow sm:rounded-xl sm:px-10 border border-slate-100">
        <div v-if="success" class="text-center py-8">
          <div class="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-green-100 mb-4">
            <Check class="h-6 w-6 text-green-600" />
          </div>
          <h3 class="text-lg font-medium text-slate-900">Félicitations !</h3>
          <p class="mt-2 text-sm text-slate-500">
            Vos paiements sont désormais configurés. Votre boutique WhatsApp est prête à recevoir des commandes.
          </p>
        </div>

        <form v-else @submit.prevent="handleSubmit" class="space-y-6">
          <div v-if="error" class="p-4 bg-red-50 text-sm text-red-700 rounded-lg">
            {{ error }}
          </div>

          <FormGroup 
            label="Clé Publique (Public Key)" 
            v-model="form.publicKey" 
            placeholder="pk_test_..." 
            required 
          />

          <FormGroup 
            label="Clé Secrète (Secret Key)" 
            v-model="form.secretKey" 
            placeholder="sk_test_..." 
            required 
          />

          <FormGroup 
            label="Webhook Hash (Optionnel)" 
            v-model="form.webhookHash" 
            placeholder="Hash de sécurité" 
          />

          <div>
            <button 
              type="submit" 
              :disabled="loading"
              class="flex w-full justify-center rounded-md border border-transparent bg-[#2d9978] py-2.5 px-4 text-sm font-medium text-white shadow-sm hover:bg-[#237a60] focus:outline-none focus:ring-2 focus:ring-[#2d9978] focus:ring-offset-2 transition-colors items-center"
            >
              <Loader2 v-if="loading" class="w-5 h-5 animate-spin mr-2" />
              Valider et Sécuriser
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import { Check, Loader2 } from 'lucide-vue-next';
import FormGroup from '../components/FormGroup.vue';

const route = useRoute();
const slug = route.params.slug;

const form = ref({
  publicKey: '',
  secretKey: '',
  webhookHash: ''
});

const loading = ref(false);
const error = ref(null);
const success = ref(false);

const handleSubmit = async () => {
  loading.value = true;
  error.value = null;

  try {
    const res = await fetch(`/api/public/setup/${slug}/notchpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form.value)
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Une erreur est survenue.');
    }

    success.value = true;
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
};
</script>
