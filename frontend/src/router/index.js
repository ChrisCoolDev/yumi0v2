import { createRouter, createWebHistory } from 'vue-router';
import { useAdminStore } from '../stores/admin';
import Dashboard from '../views/Dashboard.vue';
import Login from '../views/Login.vue';
import MerchantForm from '../views/MerchantForm.vue';

import CatalogManager from '../views/CatalogManager.vue';
import DeliveryZonesManager from '../views/DeliveryZonesManager.vue';
import NotchPaySetup from '../views/NotchPaySetup.vue';
import NotFound from '../views/NotFound.vue';

const router = createRouter({
  history: createWebHistory('/admin/'),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: Login,
    },
    {
      path: '/',
      name: 'dashboard',
      component: Dashboard,
      meta: { requiresAuth: true }
    },
    {
      path: '/merchants/new',
      name: 'merchant-new',
      component: MerchantForm,
      meta: { requiresAuth: true }
    },

    {
      path: '/merchants/:slug/edit',
      name: 'merchant-edit',
      component: MerchantForm,
      meta: { requiresAuth: true }
    },
    {
      path: '/merchants/:slug/catalog',
      name: 'merchant-catalog',
      component: CatalogManager,
      meta: { requiresAuth: true }
    },
    {
      path: '/merchants/:slug/zones',
      name: 'merchant-zones',
      component: DeliveryZonesManager,
      meta: { requiresAuth: true }
    },
    {
      path: '/setup/:slug/notchpay',
      name: 'setup-notchpay',
      component: NotchPaySetup,
      meta: { requiresAuth: false }
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: NotFound,
    }
  ]
});

router.beforeEach(async (to, from, next) => {
  const adminStore = useAdminStore();

  // Check auth via cookie on first load
  if (!adminStore.authChecked) {
    await adminStore.checkAuth();
  }

  if (to.meta.requiresAuth && !adminStore.isAuthenticated) {
    next({ name: 'login' });
  } else if (to.name === 'login' && adminStore.isAuthenticated) {
    next({ name: 'dashboard' });
  } else {
    next();
  }
});

export default router;
