<template>
  <div class="mx-auto">
    <!-- Header -->
    <div class="flex items-center justify-between mb-8">
      <div>
        <h1 class="text-xl font-medium text-slate-900 mb-1">Gestion du catalogue</h1>
        <p class="text-sm text-[#6c7280]">Gérez les catégories et les produits pour <strong>{{ route.params.slug }}</strong>.</p>
      </div>
    </div>

    <!-- Empty State -->
    <div v-if="!adminStore.loading && adminStore.catalog.length === 0" class="bg-white p-12 text-center rounded-xl border border-slate-100 shadow-sm">
      <div class="w-16 h-16 bg-slate-50 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-4">
        <Package class="w-8 h-8" />
      </div>
      <h3 class="text-lg font-medium text-slate-900">Catalogue vide</h3>
      <p class="text-slate-500 text-sm mt-1 mb-6">Commencez par créer une catégorie de produits.</p>
      <button @click="openCategoryModal()" class="text-[#2d9978] font-medium hover:underline">
        + Créer ma première catégorie
      </button>
    </div>

    <div v-else-if="!adminStore.loading">
      <!-- Tabs Navigation -->
      <div class="flex items-center gap-2 mb-6 overflow-x-auto scrollbar-hide border-b border-slate-100">
        <button 
          v-for="category in adminStore.catalog" 
          :key="category.id"
          @click="activeCategoryId = category.id"
          :class="[
            'px-4 py-2 text-sm transition-all whitespace-nowrap flex items-center gap-2',
            activeCategoryId === category.id 
              ? 'text-[#2d9978] border-b border-[#2d9978]' 
              : 'bg-white text-slate-600  hover:border-[#2d9978] hover:text-[#2d9978]'
          ]"
        >
          {{ category.name }}
          <!--<span class="text-[10px] bg-black/10 px-1.5 py-0.5 rounded-full">{{ category.products?.length || 0 }}</span>-->
        </button>
        <button @click="openCategoryModal()" class="px-4 py-2 text-sm flex items-center gap-2">
          <Plus class="w-3.5 h-3.5" /> Nouvelle catégorie
        </button>
      </div>

      <!-- Active Category Toolbar -->
      <div v-if="activeCategory" class="flex items-center justify-between mb-4 px-1">
        <div class="flex items-center gap-4">
          <!--<h2 class="text-lg font-medium text-slate-900">{{ activeCategory.name }}</h2>-->
          <div class="flex items-center gap-1">
            <button @click="openCategoryModal(activeCategory)" class="p-1.5 text-slate-400 hover:text-[#2d9978] transition-colors">
              <Edit3 class="w-4 h-4" />
            </button>
            <button @click="confirmDeleteCategory(activeCategory)" class="p-1.5 text-slate-400 hover:text-red-500 transition-colors">
              <Trash2 class="w-4 h-4" />
            </button>
          </div>
        </div>
        <button @click="openProductModal(activeCategory.id)" class="text-xs bg-white border border-slate-200 text-slate-600 px-4 py-2 rounded-[4px] hover:bg-slate-50 flex items-center gap-2 transition-all">
          <Plus class="w-3.5 h-3.5" /> Ajouter un produit
        </button>
      </div>

      <!-- Products Table (Dashboard Style) -->
      <div class="bg-white overflow-hidden min-h-[400px]">
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead class="border-b border-[#e2e8f0]">
              <tr>
                <th class="py-3 text-[13px] text-[#6c7280] font-normal w-12">#</th>
                <th class="py-3 text-[13px] text-[#6c7280] font-normal">Produit</th>
                <th class="py-3 text-[13px] text-[#6c7280] font-normal">Description</th>
                <th class="py-3 text-[13px] text-[#6c7280] font-normal">Prix</th>
                <th class="py-3 text-[13px] text-[#6c7280] font-normal">Statut</th>
                <th class="py-3 text-[13px] text-[#6c7280] font-normal text-end">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="product in activeCategory?.products" :key="product.id" class="hover:bg-slate-50/50 transition-colors">
                <td class="py-4 whitespace-nowrap">
                  <div class="text-xs text-slate-400 font-medium">{{ product.product_number }}</div>
                </td>
                <td class="py-4 whitespace-nowrap">
                  <div class="text-[13px] text-slate-700 font-medium">{{ product.name }}</div>
                  <!---->
                </td>
                <td class="py-4 whit">
                  <div v-if="product.description" class="text-[13px] text-slate-500 max-w-[300px] truncate">{{ product.description }}</div>
                </td>
                <td class="py-4 whitespace-nowrap">
                  <div class="text-[13px] text-slate-600">{{ product.price.toLocaleString() }} XFA</div>
                </td>
                <td class="py-4 whitespace-nowrap">
                  <span 
                    :class="product.is_active ? 'bg-green-50 text-emerald-600' : 'bg-slate-50 text-slate-300'"
                    class="inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] tracking-wider"
                  >
                    {{ product.is_active ? 'Actif' : 'Inactif' }}
                  </span>
                </td>
                <td class="py-4 whitespace-nowrap text-right text-sm">
                  <div class="flex items-center justify-end gap-3">
                    <button @click="openProductModal(activeCategory.id, product)" class="text-xs text-[#6c7280] hover:text-[#2d9978] underline">
                      Modifier
                    </button>
                    <button @click="confirmDeleteProduct(product)" class="text-xs text-red-400 hover:text-red-600 underline">
                      Supprimer
                    </button>
                  </div>
                </td>
              </tr>
              <tr v-if="!activeCategory?.products || activeCategory.products.length === 0">
                <td colspan="5" class="py-12 text-center">
                  <div class="text-slate-400 text-sm italic">Aucun produit dans cette catégorie.</div>
                  <button @click="openProductModal(activeCategory.id)" class="text-[#2d9978] text-xs mt-2 font-medium hover:underline">
                    + Ajouter le premier produit
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Loading State -->
    <div v-if="adminStore.loading" class="flex justify-center py-20">
      <Loader2 class="w-8 h-8 animate-spin text-[#2d9978]" />
    </div>

    <!-- Category Modal -->
    <Modal v-if="showCategoryModal" @close="showCategoryModal = false" :title="editingCategory ? 'Modifier la catégorie' : 'Nouvelle catégorie'">
      <form @submit.prevent="handleSaveCategory" class="space-y-4 p-6">
        <FormGroup label="Nom de la catégorie" v-model="categoryForm.name" placeholder="Ex: Plats de résistance" required />
        <FormGroup label="Nom en anglais (optionnel)" v-model="categoryForm.name_en" placeholder="Ex: Main courses" />
        <FormGroup label="Ordre d'affichage" type="number" v-model="categoryForm.sort_order" />
        <div class="pt-4 flex gap-3">
          <button type="button" @click="showCategoryModal = false" class="text-sm  flex-1 px-4 py-2.5 bg-slate-100 text-slate-600 rounded-[4px] hover:bg-slate-200">Annuler</button>
          <button type="submit" :disabled="modalLoading" class="text-sm flex-1 px-4 py-2.5 bg-[#2d9978] text-white rounded-[4px] hover:opacity-90 flex items-center justify-center gap-2">
            <Loader2 v-if="modalLoading" class="w-4 h-4 animate-spin" />
            {{ editingCategory ? 'Mettre à jour' : 'Créer la catégorie' }}
          </button>
        </div>
      </form>
    </Modal>

    <!-- Product Modal -->
    <Modal v-if="showProductModal" @close="showProductModal = false" :title="editingProduct ? 'Modifier le produit' : 'Nouveau produit'">
      <form @submit.prevent="handleSaveProduct" class="space-y-4 p-6">
        <div class="grid grid-cols-2 gap-4">
          <FormGroup label="Nom du produit" v-model="productForm.name" placeholder="Ex: Burger Maison" required />
          <FormGroup label="Nom en anglais" v-model="productForm.name_en" placeholder="Ex: House Burger" />
        </div>
        <FormGroup label="Description" v-model="productForm.description" placeholder="Ingrédients, options..." is="textarea" />
        <div class="grid grid-cols-2 gap-4">
          <FormGroup label="Prix (FCFA)" type="number" v-model="productForm.price" required />
          <FormGroup label="Numéro Bot (ID)" type="number" v-model="productForm.product_number" placeholder="Auto si vide" />
        </div>
        <div class="grid grid-cols-2 gap-4">
          <FormGroup label="Ordre" type="number" v-model="productForm.sort_order" />
          <div class="flex flex-col gap-2">
            <label class="text-[13px] text-[#6c7280]">Statut</label>
            <div class="flex items-center gap-4 h-[42px]">
              <label class="flex items-center gap-2 cursor-pointer">
                <input type="radio" v-model="productForm.is_active" :value="true" class="text-[#2d9978] focus:ring-[#2d9978]" />
                <span class="text-sm">Actif</span>
              </label>
              <label class="flex items-center gap-2 cursor-pointer">
                <input type="radio" v-model="productForm.is_active" :value="false" class="text-[#2d9978] focus:ring-[#2d9978]" />
                <span class="text-sm">Inactif</span>
              </label>
            </div>
          </div>
        </div>
        <div class="pt-4 flex gap-3">
          <button type="button" @click="showProductModal = false" class="text-sm flex-1 px-4 py-2.5 bg-slate-100 text-slate-600 rounded-[4px] hover:bg-slate-200 font-medium">Annuler</button>
          <button type="submit" :disabled="modalLoading" class="text-sm flex-1 px-4 py-2.5 bg-[#2d9978] text-white rounded-[4px] hover:opacity-90 flex items-center justify-center gap-2">
            <Loader2 v-if="modalLoading" class="w-4 h-4 animate-spin" />
            {{ editingProduct ? 'Mettre à jour' : 'Enregistrer le produit' }}
          </button>
        </div>
      </form>
    </Modal>
  </div>
</template>

<script setup>
import { ref, onMounted, computed, watch, inject } from 'vue';
import { useRoute } from 'vue-router';
import { useAdminStore } from '../stores/admin';
import { 
  Plus, ArrowLeft, Package, Edit3, Trash2, Loader2 
} from 'lucide-vue-next';
import FormGroup from '../components/FormGroup.vue';
import Modal from '../components/Modal.vue';

const route = useRoute();
const adminStore = useAdminStore();
const modalLoading = ref(false);
const activeCategoryId = ref(null);
const confirm = inject('confirm');

const activeCategory = computed(() => {
  return adminStore.catalog.find(c => c.id === activeCategoryId.value);
});

// Set default active category when catalog loads
watch(() => adminStore.catalog, (newVal) => {
  if (newVal.length > 0 && !activeCategoryId.value) {
    activeCategoryId.value = newVal[0].id;
  }
}, { immediate: true });

// Category Modal State
const showCategoryModal = ref(false);
const editingCategory = ref(null);
const categoryForm = ref({ name: '', name_en: '', sort_order: 0 });

// Product Modal State
const showProductModal = ref(false);
const editingProduct = ref(null);
const currentCategoryId = ref(null);
const productForm = ref({ 
  name: '', name_en: '', description: '', price: 0, 
  product_number: null, sort_order: 0, is_active: true 
});

onMounted(async () => {
  await adminStore.fetchCatalog(route.params.slug);
});

const openCategoryModal = (category = null) => {
  editingCategory.value = category;
  if (category) {
    categoryForm.value = { ...category };
  } else {
    categoryForm.value = { name: '', name_en: '', sort_order: adminStore.catalog.length + 1 };
  }
  showCategoryModal.value = true;
};

const handleSaveCategory = async () => {
  modalLoading.value = true;
  // Ne pas envoyer la liste des produits avec la catégorie
  const { products, ...cleanData } = categoryForm.value;
  const success = await adminStore.saveCategory(route.params.slug, cleanData);
  if (success) {
    showCategoryModal.value = false;
    // If it was a new category, it will automatically become active via watch
  }
  modalLoading.value = false;
};

const confirmDeleteCategory = async (category) => {
  const confirmed = await confirm({
    title: 'Supprimer la catégorie',
    message: `Supprimer "${category.name}" et TOUS ses produits ?`,
    confirmText: 'Supprimer',
    variant: 'danger',
  });
  if (confirmed) {
    await adminStore.deleteCategory(route.params.slug, category.id);
    if (activeCategoryId.value === category.id) {
      activeCategoryId.value = adminStore.catalog[0]?.id || null;
    }
  }
};

const openProductModal = (categoryId, product = null) => {
  currentCategoryId.value = categoryId;
  editingProduct.value = product;
  if (product) {
    productForm.value = { ...product };
  } else {
    const cat = adminStore.catalog.find(c => c.id === categoryId);
    productForm.value = { 
      name: '', name_en: '', description: '', price: 0, 
      product_number: null, sort_order: (cat?.products?.length || 0) + 1, 
      is_active: true,
      category_id: categoryId
    };
  }
  showProductModal.value = true;
};

const handleSaveProduct = async () => {
  modalLoading.value = true;
  const { ...cleanData } = productForm.value;
  cleanData.category_id = currentCategoryId.value;
  const success = await adminStore.saveProduct(route.params.slug, cleanData);
  if (success) showProductModal.value = false;
  modalLoading.value = false;
};

const confirmDeleteProduct = async (product) => {
  const confirmed = await confirm({
    title: 'Supprimer le produit',
    message: `Supprimer "${product.name}" ?`,
    confirmText: 'Supprimer',
    variant: 'danger',
  });
  if (confirmed) {
    await adminStore.deleteProduct(route.params.slug, product.id);
  }
};
</script>
