require('dotenv').config();
const { closeDatabase, initDatabase } = require('../db');
const { createMerchant } = require('../merchant');

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;

    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

function printUsage() {
  console.log(`
Usage:
  node src/scripts/create-merchant.js \\
    --slug resto-akwa \\
    --name "Resto Akwa" \\
    --owner-phone 2376XXXXXXXX \\
    --driver-phone 2376XXXXXXXX \\
    --notchpay-public-key pk_test... \\
    --notchpay-secret-key sk_test... \\
    --notchpay-webhook-hash whsec...

Options utiles:
  --session-name resto-akwa       Nom unique de session WhatsApp
  --auth-path ./auth/resto-akwa   Dossier auth Baileys
  --language fr                   Langue par défaut
  --currency FCFA                 Devise
  --sandbox false                 Passe NotchPay en live
`);
}

async function main() {
  const args = parseArgs(process.argv);

  if (args.help || !args.slug) {
    printUsage();
    process.exit(args.help ? 0 : 1);
  }

  await initDatabase();

  const merchant = await createMerchant({
    slug: args.slug,
    name: args.name,
    ownerPhone: args['owner-phone'],
    ownerLid: args['owner-lid'],
    whatsappPhone: args['whatsapp-phone'],
    whatsappLid: args['whatsapp-lid'],
    sessionName: args['session-name'],
    authPath: args['auth-path'],
    driverName: args['driver-name'],
    driverPhone: args['driver-phone'],
    driverLid: args['driver-lid'],
    currency: args.currency,
    language: args.language,
    notchpayPublicKey: args['notchpay-public-key'],
    notchpaySecretKey: args['notchpay-secret-key'],
    notchpayWebhookHash: args['notchpay-webhook-hash'],
    notchpaySandbox: args.sandbox === undefined ? true : String(args.sandbox).toLowerCase() !== 'false',
  });

  console.log(`Commerçant créé/mis à jour: ${merchant.name} (${merchant.slug})`);
  console.log(`Session WhatsApp: ${merchant.whatsapp.sessionName}`);
  console.log(`Auth path: ${merchant.whatsapp.authPath}`);
  console.log('');
  console.log('Redémarre le bot pour afficher le QR de cette session:');
  console.log('  docker compose restart whatsapp-bot');
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
