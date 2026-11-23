require('dotenv').config();
const { startWebhookServer, setMerchantResolver } = require('./webhook');
const { initDatabase } = require('./db');
const { loadActiveWhatsAppTenants, getMerchantKey } = require('./merchant');
const { loadActiveDeliveries } = require('./delivery');

async function startApp() {
  console.log('');
  console.log('Bot WhatsApp — Cloud API Mode');
  console.log('');

  await initDatabase();

  const tenants = await loadActiveWhatsAppTenants();

  if (tenants.length > 0) {
    console.log(`🏪 ${tenants.length} tenant(s) chargé(s).`);

    // Build a phone_number_id → merchant lookup map
    const phoneNumberIdMap = new Map();
    for (const tenant of tenants) {
      const pnid = tenant.whatsapp?.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
      if (pnid) {
        phoneNumberIdMap.set(pnid, tenant);
        console.log(`   → ${tenant.name} (phone_number_id: ${pnid})`);
      }
      await loadActiveDeliveries(tenant);
    }

    // Register resolver so webhook can find the right merchant
    setMerchantResolver((phoneNumberId) => {
      return phoneNumberIdMap.get(phoneNumberId) || tenants[0];
    });
  } else {
    console.warn('⚠️ Aucun tenant trouvé — utilisation de la config .env par défaut.');
  }

  startWebhookServer();
}

startApp().catch((err) => {
  console.error('Erreur fatale:', err);
  process.exit(1);
});
