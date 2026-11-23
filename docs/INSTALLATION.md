# Guide d'installation — Assistant WhatsApp multi-commerçants

Ce projet lance un bot WhatsApp pour commerçants camerounais avec :

- Baileys pour WhatsApp
- Groq pour le LLM cloud
- PostgreSQL pour les données multi-commerçants
- NotchPay pour MTN MoMo / Orange Money
- Une interface propriétaire `/admin` pour ajouter les commerçants

## Prérequis

- Docker Desktop installé et lancé
- Un numéro WhatsApp de test à lier au bot
- Une clé API Groq
- Un compte NotchPay si vous testez les paiements

## Configuration

Copiez l'exemple d'environnement :

```bash
cp .env.example .env
```

Variables importantes :

```env
LLM_PROVIDER=groq
GROQ_API_KEY=...
GROQ_MODEL=llama-3.1-8b-instant

DATABASE_URL=postgres://whatsapp:whatsapp@postgres:5432/whatsapp_automation

DEFAULT_MERCHANT_SLUG=default
MERCHANT_NAME=Mon Commerce
MERCHANT_PHONE=2376XXXXXXXX
DELIVERY_PHONE=2376XXXXXXXX

NOTCHPAY_PUBLIC_KEY=...
NOTCHPAY_SECRET_KEY=...
NOTCHPAY_WEBHOOK_HASH=...
NOTCHPAY_SANDBOX=true

ADMIN_TOKEN=un_long_token_secret
```

Au premier démarrage, l'app crée les tables PostgreSQL, crée le commerçant par défaut depuis `.env`, puis seed le catalogue et les zones depuis `data/products.json` et `data/zones.json`.

## Lancement

```bash
docker compose up -d --build
docker compose logs -f whatsapp-bot
```

Scannez ensuite le QR Code affiché dans les logs WhatsApp. En multi-tenant, chaque QR est étiqueté avec le nom du commerçant et le nom de session.

## Interface propriétaire

Les commerçants ne disposent pas d'un dashboard. Ils continuent à recevoir et piloter les commandes par WhatsApp.

Le propriétaire de l'application utilise l'interface web :

```txt
http://localhost:3000/admin
```

En production, exposez-la uniquement en HTTPS et configurez un `ADMIN_TOKEN` long et secret.

Depuis cette interface, vous pouvez :

- créer un commerçant
- renseigner le numéro WhatsApp du propriétaire
- renseigner les clés NotchPay du commerçant
- configurer un livreur
- démarrer la session WhatsApp du commerçant
- afficher le QR Code à scanner

## Ajouter un commerçant par CLI

Le CLI reste disponible pour dépannage ou import rapide :

```bash
docker compose exec whatsapp-bot npm run merchant:create -- \
  --slug resto-akwa \
  --name "Resto Akwa" \
  --owner-phone 2376XXXXXXXX \
  --driver-phone 2376XXXXXXXX \
  --notchpay-public-key pk_test... \
  --notchpay-secret-key sk_test... \
  --notchpay-webhook-hash whsec...
```

Puis redémarrez le bot :

```bash
docker compose restart whatsapp-bot
docker compose logs -f whatsapp-bot
```

Le bot va démarrer une session Baileys dédiée :

```txt
auth/resto-akwa/
```

Le commerçant scanne le QR avec son propre WhatsApp Business. Ensuite, ses clients écrivent à ce numéro WhatsApp, et les notifications de commande partent vers `--owner-phone`.

Vous pouvez ajouter plusieurs commerçants de cette manière. Au démarrage, le bot charge tous les `whatsapp_accounts` actifs et ouvre un socket WhatsApp par session.

## Pilotage commerçant par WhatsApp

Le propriétaire configuré avec `--owner-phone` peut répondre au bot :

```txt
liste
prêt 1234
livreur 1234
```

Le livreur configuré avec `--driver-phone` peut répondre :

```txt
liste
pris
la
livré
problème
```

## Webhook NotchPay

Exposez ce endpoint en HTTPS en production :

```txt
POST https://votre-domaine.com/webhook/notchpay
```

Dans NotchPay, activez au minimum :

- `payment.complete`
- `payment.failed`

Renseignez aussi `NOTCHPAY_WEBHOOK_HASH` dans `.env`. Le bot vérifie la signature `x-notch-signature` quand ce hash est configuré.

## Commandes utiles

```bash
docker compose logs -f whatsapp-bot
docker compose restart whatsapp-bot
docker compose down
docker compose up -d --build
```

Réinitialiser uniquement la session WhatsApp :

```bash
rm -rf auth/
docker compose restart whatsapp-bot
```

Voir PostgreSQL :

```bash
docker compose exec postgres psql -U whatsapp -d whatsapp_automation
```

## Notes multi-commerçants

La base contient déjà les tables `merchants`, `whatsapp_accounts`, `merchant_payment_accounts`, `products`, `delivery_zones`, `orders`, `payments` et `deliveries`.

Chaque tenant actif utilise :

- son `merchant_id`
- son `whatsapp_accounts.session_name`
- son dossier `auth_path`
- ses clés NotchPay
- son catalogue
- ses zones
- ses livreurs
