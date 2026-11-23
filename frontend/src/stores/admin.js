import { defineStore } from 'pinia';
import axios from 'axios';

// Set base URL for API
const api = axios.create({
  baseURL: '/api/admin/',
  withCredentials: true, // Always send cookies
});

// Toast notification state (reactive outside store)
let _toastCallback = null;
export function onToast(cb) { _toastCallback = cb; }
function showToast(message, type = 'success') {
  if (_toastCallback) _toastCallback({ message, type, id: Date.now() });
}

export const useAdminStore = defineStore('admin', {
  state: () => ({
    merchants: [],
    loading: false,
    error: null,
    authenticated: false,
    authChecked: false,
    catalog: [],
  }),

  getters: {
    isAuthenticated: (state) => state.authenticated,
  },

  actions: {
    async checkAuth() {
      try {
        await api.get('me');
        this.authenticated = true;
      } catch {
        this.authenticated = false;
      } finally {
        this.authChecked = true;
      }
    },

    async login(token) {
      this.error = null;
      try {
        const res = await api.post('login', { token });
        if (res.data.success) {
          this.authenticated = true;
          return true;
        }
      } catch (err) {
        this.error = err.response?.data?.error || `Erreur: ${err.message}`;
        return false;
      }
    },

    async logout() {
      try { await api.post('logout'); } catch { /* ignore */ }
      this.authenticated = false;
    },

    async fetchMerchants() {
      if (!this.authenticated) return;
      this.loading = true;
      try {
        const res = await api.get('merchants');
        this.merchants = res.data;
      } catch (err) {
        if (err.response?.status === 401) {
          this.authenticated = false;
        }
        this.error = err.message;
      } finally {
        this.loading = false;
      }
    },


    async createMerchant(data) {
      try {
        await api.post('merchants', data);
        showToast('Commerçant créé avec succès');
        await this.fetchMerchants();
        return true;
      } catch (err) {
        const msg = err.response?.data?.error || err.message;
        showToast(msg, 'error');
        this.error = msg;
        return false;
      }
    },

    async updateMerchant(slug, data) {
      try {
        await api.put(`merchants/${slug}`, data);
        showToast('Commerçant mis à jour');
        await this.fetchMerchants();
        return true;
      } catch (err) {
        const msg = err.response?.data?.error || err.message;
        showToast(msg, 'error');
        this.error = msg;
        return false;
      }
    },


    async deleteMerchant(slug) {
      try {
        await api.delete(`merchants/${slug}`);
        showToast('Commerçant supprimé');
        await this.fetchMerchants();
        return true;
      } catch (err) {
        const msg = err.response?.data?.error || err.message;
        showToast(msg, 'error');
        this.error = msg;
        return false;
      }
    },

    async fetchCatalog(slug) {
      this.loading = true;
      try {
        const res = await api.get(`merchants/${slug}/catalog`);
        this.catalog = res.data;
      } catch (err) {
        this.error = err.message;
      } finally {
        this.loading = false;
      }
    },

    async saveCategory(slug, data) {
      try {
        await api.post(`merchants/${slug}/catalog/categories`, data);
        showToast('Catégorie enregistrée');
        await this.fetchCatalog(slug);
        return true;
      } catch (err) {
        showToast(err.response?.data?.error || err.message, 'error');
        this.error = err.message;
        return false;
      }
    },

    async deleteCategory(slug, id) {
      try {
        await api.delete(`merchants/${slug}/catalog/categories/${id}`);
        showToast('Catégorie supprimée');
        await this.fetchCatalog(slug);
        return true;
      } catch (err) {
        showToast(err.response?.data?.error || err.message, 'error');
        this.error = err.message;
        return false;
      }
    },

    async saveProduct(slug, data) {
      try {
        await api.post(`merchants/${slug}/catalog/products`, data);
        showToast('Produit enregistré');
        await this.fetchCatalog(slug);
        return true;
      } catch (err) {
        showToast(err.response?.data?.error || err.message, 'error');
        this.error = err.message;
        return false;
      }
    },

    async deleteProduct(slug, id) {
      try {
        await api.delete(`merchants/${slug}/catalog/products/${id}`);
        showToast('Produit supprimé');
        await this.fetchCatalog(slug);
        return true;
      } catch (err) {
        showToast(err.response?.data?.error || err.message, 'error');
        this.error = err.message;
        return false;
      }
    }
  }
});
