# Voltix API

[English](README.en.md) | **Français**

Le back end de **Voltix**, une boutique d'électronique en français : catalogue avec variantes, caractéristiques, facettes et recherche ; panier côté serveur ; paiement avec **Stripe Checkout (mode test)** ; commandes, avis, une API d'administration et un tableau de bord.

L'application web vit dans son propre dépôt (`voltix-web`). Ce dépôt ne contient que l'API. Les contenus produits, les e-mails et les données de seed sont en français ; le code, les commentaires et les commits sont en anglais. Le README anglais est [README.en.md](README.en.md). La devise est l'EUR, le fuseau métier est `Europe/Paris`, et tout est stocké en UTC.

- [Ce que fait l'API](#ce-que-fait-lapi)
- [Stack](#stack)
- [Architecture](#architecture)
- [Comment le stock reste correct](#comment-le-stock-reste-correct)
- [Panier](#panier)
- [Paiement et commandes](#paiement-et-commandes)
- [Webhook Stripe et flux avec la CLI Stripe](#webhook-stripe-et-flux-avec-la-cli-stripe)
- [Catalogue, recherche et facettes](#catalogue-recherche-et-facettes)
- [Authentification](#authentification)
- [Avis](#avis)
- [Tâches en arrière-plan](#tâches-en-arrière-plan)
- [Résumé du contrat d'API](#résumé-du-contrat-dapi)
- [Variables d'environnement](#variables-denvironnement)
- [Scripts](#scripts)
- [Installation locale](#installation-locale)
- [Docker](#docker)
- [Tests, couverture et CI](#tests-couverture-et-ci)
- [Postman](#postman)
- [Notes de sécurité](#notes-de-sécurité)
- [Limites](#limites)
- [Dépannage](#dépannage)
- [Organisation du projet et conventions](#organisation-du-projet-et-conventions)

## Ce que fait l'API

**Clients**

- Parcourir un arbre de catégories (3 niveaux au plus), des marques, et des fiches produit avec variantes (couleur, stockage, mémoire, etc.), tableaux de caractéristiques, disponibilité, notes et avis.
- Filtrer les listes par marque, prix, disponibilité, note, promotion et caractéristiques propres à la catégorie, avec le nombre de résultats par facette. Trier, rechercher avec suggestions, comparer jusqu'à 3 produits.
- Utiliser un panier en invité ou connecté (fusionné à la connexion), gérer un carnet d'adresses, payer via Stripe Checkout, suivre ses commandes, télécharger la facture d'une commande payée, et noter les produits achetés.
- S'inscrire avec un e-mail et un code à 6 chiffres, ou se connecter avec Google.

**Administrateur**

- Gérer les marques, catégories, définitions de caractéristiques, produits, variantes, images et stock (avec l'historique des mouvements).
- Expédier et livrer les commandes, modérer les avis, et consulter le tableau de bord (`GET /admin/stats`).

Les clients ont le rôle `CUSTOMER`. L'administrateur a le rôle `ADMIN` et est créé par le seed à partir de `ADMIN_EMAIL` et `ADMIN_PASSWORD`.

## Stack

| Domaine          | Choix                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| Exécution        | Node.js 26.15.0, pnpm 12.25.1, TypeScript 6 (strict)                                                 |
| Framework        | NestJS (adaptateur Express), un monolithe modulaire                                                  |
| Base de données  | PostgreSQL 18 avec `pg_trgm` et `unaccent` ; Drizzle ORM v1 RC via `@nestjs/drizzle`                 |
| Files            | Redis (AOF activé) et BullMQ                                                                         |
| Validation       | Zod 4 avec `nestjs-zod`                                                                              |
| Authentification | Notre propre conception JWT (`@nestjs/jwt`), `bcrypt`, cookies httpOnly ; connexion Google avec PKCE |
| Paiements        | Le paquet officiel `stripe`, sessions Checkout en mode test                                          |
| Images           | Multer (stockage en mémoire) et Cloudinary                                                           |
| E-mail           | Nodemailer (MailHog en local, SMTP Gmail en production)                                              |
| Logs et sécurité | Pino avec masquage, helmet, `@nestjs/throttler`                                                      |
| Tests            | Vitest (avec SWC), Supertest, Testcontainers                                                         |
| Qualité          | ESLint, Prettier, `tsc --noEmit`, Husky, lint-staged, commitlint                                     |
| Livraison        | Docker, Docker Compose, GitHub Actions, GHCR, un VPS OVH                                             |

Les versions sont figées : `.npmrc` contient `save-exact=true` et `engine-strict=true`, `.nvmrc` contient la version de Node, et `package.json` a `engines` et `packageManager`.

## Architecture

Une seule image tourne en deux processus : l'**API** (HTTP) et le **worker** (traitement des files). Ils partagent Postgres et Redis.

```mermaid
flowchart LR
  Web[voltix-web] -->|HTTPS, cookies| API[Processus API<br/>NestJS, /api/v1]
  Stripe[Stripe] -->|webhook signé| API
  API --> PG[(PostgreSQL)]
  API -->|mise en file après commit| Redis[(Redis + BullMQ)]
  API --> Cloud[Cloudinary]
  API -->|création de session, remboursement| Stripe
  Redis --> Worker[Processus worker]
  Worker --> PG
  Worker -->|e-mail| SMTP[SMTP]
  Worker -->|suppression d'images| Cloud
  Worker -->|expiration de sessions| Stripe
```

Les modules sont dans `src/modules/*` : `auth`, `users`, `addresses`, `brands`, `categories`, `admin-catalog`, `products`, `catalog`, `search`, `inventory`, `cart`, `checkout`, `orders`, `invoices`, `webhooks`, `reviews`, `dashboards`, `reconciliation`, `health`. L'infrastructure (Redis, files, e-mail, assets, paiements, housekeeping) est dans `src/infrastructure/*`. Les contrôleurs restent fins ; les règles vivent dans les services.

Trois règles tiennent la conception :

1. **La base de données est le garde-fou.** Le stock, le statut des commandes et les agrégats d'avis ne changent que par leur service propriétaire, avec des mises à jour conditionnelles dans des transactions. Le code ne lit jamais une valeur pour la réécrire ensuite.
2. **Mise en file après le commit.** Une tâche n'est ajoutée à une file qu'une fois la transaction qui la justifie validée.
3. **Chaque tâche et chaque gestionnaire de webhook peut être rejoué sans danger.** Une nouvelle tentative, une livraison en double ou un second worker ne causent aucun dégât.

Les migrations sont une étape séparée (`pnpm db:migrate`). L'API ne migre jamais au démarrage.

## Comment le stock reste correct

Le moment risqué dans une boutique, c'est deux clients qui achètent la dernière unité. L'API empêche la survente avec la base de données, pas avec des vérifications dans le code.

- `product_variants.stock_available` est le nombre d'unités vendables, déjà net des réservations. Il a un `CHECK (stock_available >= 0)`.
- Chaque changement écrit une ligne dans `stock_movements` dans la **même transaction** (`RECEIPT`, `ADJUSTMENT`, `RESERVE`, `RELEASE`). L'invariant : pour chaque variante, `stock_available` est égal à la somme des deltas de ses mouvements. Le stock initial du seed est un `RECEIPT`.
- Le stock ne change que par `InventoryService`.

**Réserver.** `reserve(lines, orderId, tx)` trie les lignes par identifiant de variante, puis exécute une requête par ligne :

```sql
UPDATE product_variants
SET stock_available = stock_available - :qty
WHERE id = :id AND is_active AND stock_available >= :qty
RETURNING ...
```

Si une requête ne modifie aucune ligne, l'appel lève `409 INSUFFICIENT_STOCK` (avec l'identifiant de la variante et la quantité restante) et toute la transaction est annulée : une réservation est tout ou rien.

Pourquoi c'est sûr en concurrence :

- **Pas de mise à jour perdue.** La vérification (`stock_available >= :qty`) et la décrémentation sont une seule requête. PostgreSQL verrouille la ligne le temps de la requête : deux réservations parallèles de la dernière unité sont sérialisées. La première correspond, la seconde réévalue la condition sur la nouvelle valeur, ne correspond à rien et échoue. Une seule gagne, et le stock ne passe jamais sous zéro. Le `CHECK` est un second filet.
- **Pas d'interblocage.** Deux commandes contenant les mêmes variantes dans un ordre différent verrouilleraient chacune une ligne et s'attendraient l'une l'autre. Trier les lignes par `variant_id` donne le même ordre de verrouillage à toutes les transactions.
- **La libération n'a lieu qu'une fois.** `release(orderId, tx)` n'est appelée que dans la même transaction que le passage de la commande de `PENDING_PAYMENT` à `EXPIRED` ou `CANCELLED`. Ce passage est lui-même une mise à jour conditionnelle (`WHERE status = 'PENDING_PAYMENT' RETURNING`), et un seul appelant peut la gagner. Quand la tâche d'expiration, un webhook Stripe et une annulation du client se déclenchent en même temps, le stock revient exactement une fois.

**Disponibilité** montrée aux clients : `OUT_OF_STOCK` à 0, `LOW_STOCK` de 1 à 5 (la quantité n'est renvoyée que dans ce cas), `IN_STOCK` sinon. Un produit est aussi disponible que sa meilleure variante active.

**Tests.** Les tests de concurrence tournent sur un vrai PostgreSQL (Testcontainers), jamais avec des mocks : 20 réservations parallèles de la dernière unité, réservations multi-lignes dans des ordres opposés, double libération, et l'invariant vérifié après chaque test. `pnpm test:concurrency:repeat` répète la suite environ 50 fois. Les mêmes courses sont testées de nouveau au niveau HTTP (`POST /checkout` parallèles, courses entre webhook et expiration).

## Panier

- Le panier est côté serveur pour tout le monde. Un invité reçoit un cookie httpOnly `cart_token` (32 octets aléatoires, seul le hash SHA-256 est stocké) au premier ajout. Un utilisateur connecté a un seul panier.
- **Fusion à la connexion.** La connexion (et le callback Google) fusionne le panier invité dans le panier de l'utilisateur : les quantités sont additionnées et plafonnées à 10 par ligne, le panier invité est supprimé et le cookie effacé.
- Les prix sont toujours lus en base. `price_at_add_cents` ne sert qu'à l'indicateur `priceChanged`.
- Ajouter ou modifier une quantité au-delà du stock répond `409 INSUFFICIENT_STOCK` avec la quantité restante. Les variantes inactives et les produits qui ne sont pas `ACTIVE` ne peuvent pas être ajoutés, et les lignes existantes qui les concernent reviennent avec `issue: 'UNAVAILABLE'`.
- Les totaux sont calculés côté serveur. La livraison vaut `SHIPPING_FEE_CENTS`, gratuite à partir de `FREE_SHIPPING_THRESHOLD_CENTS`. La TVA incluse dans le total est `round(total * 20 / 120)`, calculée une seule fois sur le total (la règle d'arrondi unique).
- Le panier ne **réserve pas** le stock. Les paniers invités expirés sont supprimés par une tâche de housekeeping.

## Paiement et commandes

`POST /checkout` demande un client dont l'e-mail est vérifié, un en-tête `Idempotency-Key` et un corps `{ shippingAddressId }`. Le client n'envoie jamais de prix, de total ni de frais de livraison.

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT: POST /checkout
  PENDING_PAYMENT --> PAID: webhook completed
  PENDING_PAYMENT --> EXPIRED: tâche d'expiration ou webhook expired
  PENDING_PAYMENT --> CANCELLED: annulation par le client
  EXPIRED --> PAID: payée après expiration, stock réservé de nouveau
  EXPIRED --> CANCELLED: payée après expiration, stock épuisé, remboursée
  PAID --> SHIPPED: expédition par l'admin
  SHIPPED --> DELIVERED: livraison par l'admin
```

1. **Une transaction.** Verrouiller la ligne du panier de l'utilisateur, relire les lignes avec les prix actuels, refuser un panier vide ou une ligne indisponible, calculer les totaux, appeler `InventoryService.reserve`, puis créer la commande en `PENDING_PAYMENT` avec `expires_at = now() + CHECKOUT_RESERVATION_MINUTES`, les instantanés des lignes et l'instantané de l'adresse.
2. **Une commande en attente par utilisateur.** Si l'utilisateur en a déjà une, elle est d'abord expirée (mise à jour conditionnelle, stock libéré, session Stripe expirée au mieux). L'index unique partiel `orders_user_pending_uq` (`UNIQUE (user_id) WHERE status = 'PENDING_PAYMENT'`) est le garde-fou : deux paiements parallèles d'un même utilisateur donnent un gagnant, et l'autre reçoit `409 CHECKOUT_IN_PROGRESS`.
3. **Idempotence.** La même `Idempotency-Key` du même utilisateur renvoie la commande existante et son lien de paiement avec un `200`, au lieu d'en créer une autre.
4. **Après le commit**, l'API crée la session Stripe Checkout (mode `payment` ; une ligne par article, plus les frais de livraison sur une ligne à part ; `client_reference_id` et les métadonnées portent l'identifiant de la commande ; la session expire avec la commande). L'identifiant de session est stocké sur la commande.
5. **Si Stripe échoue** après le commit, la commande est expirée et le stock libéré dans une nouvelle transaction, et la réponse est `502 PAYMENT_PROVIDER_ERROR`. Un balayage de housekeeping expire aussi les commandes `PENDING_PAYMENT` qui n'ont jamais reçu de session après 2 minutes, au cas où le processus s'arrêterait entre les deux.
6. Le panier n'est **pas** vidé par le paiement ; il l'est quand le paiement réussit. Le retour depuis Stripe n'est jamais cru : l'application web interroge `GET /orders/:id` jusqu'à ce que le statut soit `PAID`.

`POST /orders/:id/cancel` fonctionne pour le propriétaire, sur une commande `PENDING_PAYMENT` uniquement. Tout autre cas répond `409 ORDER_NOT_CANCELLABLE`.

Chaque commande a un numéro lisible (`VX-2026-000123`, issu d'une séquence). Les lignes de commande sont des instantanés de prix : les changements ultérieurs du catalogue ne modifient jamais une ancienne commande. Une commande payée a une facture PDF à `GET /orders/:id/invoice` (jamais mise en cache ; une commande non payée répond 404).

Stripe exige qu'une session Checkout dure au moins 30 minutes, donc `CHECKOUT_RESERVATION_MINUTES` a un minimum de 30 et l'API refuse de démarrer en dessous.

## Webhook Stripe et flux avec la CLI Stripe

`POST /api/v1/webhooks/stripe` est public (sans connexion), exclu du throttler, et protégé par la **signature** du corps brut de la requête.

1. Une signature invalide ou absente répond `400` et rien n'est traité.
2. L'identifiant de l'événement est inséré dans `payment_events` (`ON CONFLICT DO NOTHING`). Un événement déjà traité répond `200` tout de suite. Le traitement est aussi rejouable sans danger, car chaque changement d'état est une mise à jour conditionnelle.
3. `checkout.session.completed` avec `payment_status = paid` : passage conditionnel `PENDING_PAYMENT -> PAID`, enregistrement de `paid_at` et du payment intent, retrait des variantes achetées du panier de l'acheteur, mise en file de l'e-mail de confirmation.
4. `checkout.session.expired` : passage conditionnel `PENDING_PAYMENT -> EXPIRED` et libération du stock.
5. **Payée après expiration** (la commande est déjà `EXPIRED` ou `CANCELLED` quand le paiement arrive) : tenter de réserver de nouveau toutes les lignes de façon atomique. Si cela réussit, la commande devient `PAID`. Sinon, le paiement est remboursé (avec une clé d'idempotence), la commande devient `CANCELLED` avec `cancel_reason = 'PAID_AFTER_EXPIRY_REFUNDED'`, et un avis de remboursement est mis en file.
6. Les types d'événements inconnus répondent `200` et sont ignorés. Une panne passagère (base indisponible) répond `500` pour que Stripe réessaie. L'API ne répond jamais `200` pour un événement qu'elle n'a pas enregistré.

Seul le mode test est pris en charge. Avec `NODE_ENV=production`, l'API refuse de démarrer avec une clé live (`sk_live_...`).

### L'essayer en local avec la CLI Stripe

La CLI Stripe est installée et connectée en dehors de ce dépôt (`stripe login`).

```bash
# 1. Dans un terminal : transférer à l'API locale les deux événements qu'elle gère
pnpm stripe:listen
# Il affiche un secret de signature qui commence par whsec_

# 2. Mettre ce secret dans votre .env local comme STRIPE_WEBHOOK_SECRET, puis relancer l'API
pnpm dev

# 3. Lancer le worker (e-mails, expiration des commandes) dans un autre terminal
pnpm worker:dev
```

Ensuite, utilisez l'application web (ou Postman) pour passer commande, et payez sur la page Stripe avec une carte de test de la documentation Stripe (par exemple `4242 4242 4242 4242`, une date d'expiration future, un CVC quelconque). La commande passe à `PAID`, et l'e-mail de confirmation apparaît dans MailHog sur <http://localhost:8025>.

Le webhook n'est pas dans la collection Postman, car il demande une signature valide.

## Catalogue, recherche et facettes

- Les endpoints publics du catalogue se prêtent au cache (`Cache-Control: public, max-age=30`). Les routes du panier, de l'authentification, des commandes et de l'admin ne sont jamais mises en cache. Seuls les produits `ACTIVE` des catégories actives sont visibles.
- **Filtres** (paramètres de requête) : `category` (slug, inclut les descendantes), `brand` (slugs séparés par des virgules), `q`, `minPrice` et `maxPrice` (centimes), `inStock=true`, `minRating` (1 à 5), `onSale=true`, et les caractéristiques sous la forme `attr[<key>]=v1,v2` (ENUM, TEXT, BOOLEAN) ou `attr[<key>][min]` et `attr[<key>][max]` (NUMBER). Un filtre de prix, de disponibilité ou de caractéristique de variante retient un produit quand **une variante active** correspond.
- **Tri** : `relevance` (seulement avec `q`), `price_asc`, `price_desc`, `rating_desc`, `newest`, avec des départages stables. `page` et `pageSize` (24 par défaut, 48 au maximum).
- Les **facettes** viennent dans la même réponse et sont **disjonctives** : le nombre de résultats d'une facette ignore la sélection de cette même facette, donc un client qui coche une marque voit encore les autres marques et leurs nombres. Les facettes de caractéristiques ne sont renvoyées que pour une liste d'une seule catégorie feuille ; les catégories parentes et les recherches renvoient les facettes marque, prix, disponibilité et note.
- La **recherche** combine la recherche plein texte de PostgreSQL (configuration française, accents retirés) et la similarité par trigrammes pour les fautes de frappe. Les correspondances exactes de SKU et d'EAN passent en premier. `GET /search/suggestions?q=` demande 2 caractères, est limité par le throttler, et renvoie jusqu'à 5 produits, 3 catégories et 3 marques.
- **Comparaison** : `GET /products/compare?slugs=a,b,c` prend 2 ou 3 produits de la même catégorie et renvoie des lignes alignées avec un indicateur `allEqual`.
- `GET /home`, `GET /products/:slug/related` et `GET /sitemap` sont calculés côté serveur.
- `products.min_price_cents` et `max_compare_at_cents` sont dénormalisés pour que les listes trient et filtrent par prix sans joindre les variantes. Ils sont mis à jour dans la transaction de chaque changement de variante.

Notes sur le modèle de données : les définitions de caractéristiques (`attribute_definitions`) appartiennent à une catégorie feuille et ont une portée, `PRODUCT` ou `VARIANT`. Celles de portée VARIANT sont les **axes** d'un produit : toutes les variantes d'un produit renseignent les mêmes axes, et une combinaison de valeurs est unique par produit. Les produits n'appartiennent qu'à des catégories feuilles. Les index de recherche (GIN plein texte sur le texte sans accents, trigrammes sur les noms) utilisent un enrobage immuable autour de `unaccent`, créé par une migration.

## Authentification

C'est notre propre conception JWT, sans framework d'authentification.

- **Jeton d'accès** : un JWT (HS256, l'algorithme est imposé à la vérification, `iss` et `aud` sont renseignés) avec `sub` et `role`, de durée `ACCESS_TOKEN_TTL_MINUTES`.
- **Jeton de rafraîchissement** : une valeur aléatoire opaque (32 octets), stockée uniquement sous forme de hash SHA-256 dans `refresh_tokens`, de durée `REFRESH_TOKEN_TTL_DAYS`, **renouvelée à chaque rafraîchissement** et regroupée dans un `family_id`.
- **Cookies** : les deux jetons sont httpOnly, `SameSite=Lax`, `Secure` en production, nommés `access_token` et `refresh_token`. Le cookie de rafraîchissement est limité aux routes d'authentification (`Path=/api/v1/auth`). Aucun jeton n'est renvoyé dans un corps de réponse ni stocké dans le navigateur. `Authorization: Bearer <token>` est aussi accepté, pour Postman et les tests.
- **Guards** : un `JwtAuthGuard` global (les routes s'en exemptent avec `@Public()`), puis `RolesGuard` avec `@Roles(...)`. Après avoir vérifié le JWT, le guard **charge l'utilisateur par son identifiant** et utilise le rôle de la base, donc un admin rétrogradé perd l'accès immédiatement.

**Cycle de vie des jetons**

```mermaid
sequenceDiagram
  participant W as Web
  participant A as API
  W->>A: POST /auth/login
  A-->>W: Set-Cookie access_token, refresh_token (famille F)
  Note over W,A: le jeton d'accès expire
  W->>A: POST /auth/refresh (cookie de rafraîchissement)
  A->>A: UPDATE ... SET revoked_at = now() WHERE id = ? AND revoked_at IS NULL
  A-->>W: nouveaux cookies (même famille F)
  W->>A: POST /auth/refresh (l'ancien jeton de nouveau)
  alt renouvelé il y a moins de 10 s
    A-->>W: 401 TOKEN_ROTATED (famille conservée : deux onglets en concurrence)
  else renouvelé il y a plus de 10 s
    A-->>W: 401 et toute la famille F est révoquée (un jeton volé a été rejoué)
  end
```

Le renouvellement est atomique : un seul de plusieurs rafraîchissements simultanés l'emporte. La déconnexion révoque la famille. Une réinitialisation de mot de passe révoque toutes les familles de l'utilisateur.

**CSRF (guard Origin).** Un guard global compare l'en-tête `Origin` à `WEB_ORIGIN` sur les requêtes `POST`, `PUT`, `PATCH` et `DELETE` qui s'appuient sur un cookie (cookies de session ou cookie du panier invité), ainsi que sur la connexion, le rafraîchissement et la déconnexion. Un `Origin` absent ou incorrect est refusé, dans tous les environnements. Les requêtes Bearer ne sont pas concernées. Le webhook Stripe est exempté, car il est vérifié par sa signature.

**Mots de passe** : `bcrypt` avec le coût `BCRYPT_COST` (au moins 12 en production). Les mots de passe font de 8 à 72 octets (les plus longs sont refusés, jamais tronqués en silence). La connexion exécute une comparaison factice quand l'e-mail n'existe pas, pour que le temps de réponse ne révèle pas les comptes.

**Codes à usage unique (OTP, Redis).** Finalités : `EMAIL_VERIFICATION` et `PASSWORD_RESET`.

- 6 chiffres issus de `crypto.randomInt`, stockés sous forme de HMAC (clé `OTP_HMAC_SECRET`) de la finalité et de l'e-mail, valables 10 minutes, 5 tentatives au maximum.
- 60 secondes d'attente entre deux envois, et un plafond quotidien par e-mail et par finalité.
- La vérification est une **vérification et consommation atomique** (un seul script Redis), donc un code ne sert qu'une fois même si deux requêtes se font concurrence.
- Les endpoints d'envoi donnent la même réponse générique et suivent le même chemin, que l'e-mail existe ou non. L'e-mail est seulement **mis en file** ; le worker l'envoie.

**Inscription et connexion.** `POST /auth/sign-up` (avec `acceptsTerms: true`) crée un compte non vérifié et envoie un code par e-mail. `POST /auth/verify-email` le consomme. La connexion refuse un e-mail non vérifié avec `403 EMAIL_NOT_VERIFIED`. Une inscription avec une adresse déjà vérifiée répond exactement comme pour une nouvelle, et une nouvelle inscription sur une adresse non vérifiée la reprend, pour que personne ne puisse squatter une adresse.

**Connexion Google** (code d'autorisation avec PKCE et vérification de `state`) :

1. L'application web appelle `POST /auth/google/start` avec `{ acceptsTerms }`. L'API répond `{ url }` et pose un cookie d'état httpOnly de courte durée (10 minutes).
2. L'application web redirige le navigateur vers cette URL. Google redirige vers `GOOGLE_REDIRECT_URI`, qui doit être une page de `WEB_ORIGIN`.
3. Cette page envoie `{ code, state }` à `POST /auth/google/callback`. L'API compare l'état au cookie, échange le code, vérifie le jeton d'identité (signature, expiration, audience) et ouvre la session.

Les comptes sont rapprochés par l'identifiant Google. Un compte existant non vérifié avec le même e-mail est lié, mais son mot de passe est supprimé et ses sessions sont fermées, pour que personne ne garde un accès à un compte qu'il n'a pas vérifié. Un e-mail déjà lié à un autre compte Google est refusé.

**Admin** : créé par le seed à partir de `ADMIN_EMAIL` et `ADMIN_PASSWORD` (vérifié, idempotent). Le seed n'envoie aucun e-mail.

## Avis

- Seul un client ayant une commande en `PAID`, `SHIPPED` ou `DELIVERED` contenant une variante du produit peut le noter, une fois par produit. Il peut modifier ou supprimer son avis. Note de 1 à 5, titre jusqu'à 100 caractères, texte jusqu'à 2000, en texte brut.
- Un avis est publié tout de suite. Un admin peut le masquer ou le rendre visible ; un avis masqué n'est ni listé ni compté, et l'auteur ne peut pas en écrire un second.
- Les colonnes de note du produit (moyenne, nombre et les cinq décomptes) changent **dans la même transaction** que tout changement d'avis. La transaction verrouille d'abord la ligne du produit, puis recalcule les agrégats à partir des avis publiés, donc des avis parallèles sur un même produit ne peuvent pas perdre de mise à jour et les chiffres ne peuvent pas dériver.
- L'auteur est affiché avec son prénom et l'initiale de son nom. Le nom de famille, l'e-mail et l'identifiant de l'utilisateur ne sont jamais dans la réponse.
- `GET /products/:slug/reviews/eligibility` indique à un client connecté s'il peut noter, et sinon pourquoi.

## Tâches en arrière-plan

Redis tourne avec l'AOF activé. Le worker (`src/worker.ts`, même image, autre commande) exécute quatre files BullMQ, avec nouvelles tentatives, délai croissant et arrêt propre.

| File           | Tâches                                                                                                                                                                                                                                               |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `email`        | Codes de vérification d'e-mail et de réinitialisation, confirmation de commande, commande expédiée, avis de remboursement                                                                                                                            |
| `orders`       | Une tâche différée `expire:<orderId>` à l'`expires_at` de la commande, qui appelle la même expiration conditionnelle que le webhook                                                                                                                  |
| `housekeeping` | Toutes les 5 minutes : expirer les commandes `PENDING_PAYMENT` périmées (après `expires_at`, ou sans session Stripe après 2 minutes) et supprimer les paniers invités expirés. Chaque nuit à 03:30 heure de Paris : réconciliation (voir ci-dessous) |
| `assets`       | Retirer de Cloudinary une image supprimée                                                                                                                                                                                                            |

**Réconciliation nocturne.** Les colonnes dénormalisées ne peuvent dériver que si un bug ou une modification manuelle contourne le service qui les maintient. Chaque nuit, la tâche liste les produits dont `min_price_cents` ou `max_compare_at_cents` diffère de leurs variantes actives, ou dont les colonnes de note diffèrent de leurs avis publiés, et les répare dans une transaction qui tient le verrou du produit. Elle vérifie aussi l'invariant du stock, mais ne **modifie jamais le stock** : un écart est journalisé au niveau erreur, car le registre et la colonne de stock enregistrent tous deux des événements réels et seule une personne peut dire lequel a tort.

## Résumé du contrat d'API

Tout est sous `/api/v1`. Les formes (`ProductCard`, `ListingResponse`, `ProductDetail`, `Cart`, `Order`, `Review` et les autres) sont figées, car l'application web est conçue contre elles : on peut ajouter des champs, jamais en renommer ni en retirer sans décision explicite. La liste complète des routes et des formes est le fichier généré `openapi.json`.

- **Les montants** sont des nombres entiers de centimes, TVA incluse. Les dates sont des chaînes ISO en UTC.
- **Pagination** : `page` et `pageSize` (la valeur par défaut et le maximum dépendent de la liste : produits 24 et 48, la plupart des autres 20 et 100), répondue sous la forme `{ items, page, pageSize, total }`.
- **Les erreurs** ont le corps `{ statusCode, code, message, details? }`. Les messages sont en anglais, et l'application web associe le `code` stable à du français. Codes : `INSUFFICIENT_STOCK`, `VARIANT_UNAVAILABLE`, `CART_EMPTY`, `CHECKOUT_IN_PROGRESS`, `IDEMPOTENCY_KEY_REQUIRED`, `ORDER_NOT_CANCELLABLE`, `INVALID_ORDER_TRANSITION`, `PAYMENT_PROVIDER_ERROR`, `REVIEW_NOT_ALLOWED`, `REVIEW_ALREADY_EXISTS`, `EMAIL_NOT_VERIFIED`, `OTP_INVALID`, `OTP_EXPIRED`, `TOKEN_EXPIRED`, `TOKEN_ROTATED`, `VALIDATION_ERROR`, `NOT_FOUND`, `BAD_REQUEST`, `GOOGLE_NOT_ALLOWED`, `TOO_MANY_REQUESTS`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`.
- **Limites de débit** : une limite globale de 100 requêtes par minute, et des limites plus strictes sur la connexion, l'inscription, les envois d'OTP, le rafraîchissement, les routes Google, le paiement (5 par minute), la création d'avis (5 par minute) et les suggestions de recherche.

| Domaine          | Endpoints                                                                                                                                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalogue public | `GET /home`, `/categories/tree`, `/categories/:slug`, `/brands`, `/brands/:slug`, `/products` (liste, filtres, facettes), `/products/:slug`, `/products/:slug/related`, `/products/compare`, `/search/suggestions`, `/sitemap`, `/products/:slug/reviews`                                                           |
| Authentification | `POST /auth/sign-up`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/google/start`, `/auth/google/callback`                                                                                             |
| Client           | `GET` et `PATCH /me`, `GET` et `POST /me/addresses`, `PATCH` et `DELETE /me/addresses/:id`, `GET /me/reviews`                                                                                                                                                                                                       |
| Panier           | `GET /cart`, `POST /cart/items`, `PATCH` et `DELETE /cart/items/:id`                                                                                                                                                                                                                                                |
| Commandes        | `POST /checkout`, `GET /orders`, `GET /orders/:id`, `POST /orders/:id/cancel`, `GET /orders/:id/invoice`                                                                                                                                                                                                            |
| Avis             | `GET /products/:slug/reviews/eligibility`, `POST /products/:slug/reviews`, `PATCH` et `DELETE /reviews/:id`                                                                                                                                                                                                         |
| Webhook          | `POST /webhooks/stripe`                                                                                                                                                                                                                                                                                             |
| Admin            | Marques, catégories, définitions de caractéristiques, produits, variantes, images, stock (`POST /admin/variants/:id/stock`, `GET /admin/variants/:id/stock-movements`, `GET /admin/inventory?lowStock=true`), commandes (liste, détail, expédition, livraison), avis (liste, masquer, afficher), `GET /admin/stats` |

**Swagger** est servi sur `/api/docs` uniquement quand `SWAGGER_ENABLED=true` (mettez `false` en production). Pour écrire le document OpenAPI que lit l'application web :

```bash
pnpm openapi:export    # écrit openapi.json à la racine du dépôt
```

`openapi.json` est généré et commité. Relancez l'export quand une route ou une forme change.

## Variables d'environnement

Copiez `.env.example` vers `.env`. `.env` est ignoré par Git et jamais commité. Un test vérifie que `.env.example`, le schéma Zod (`src/config/env.schema.ts`) et les deux tableaux ci-dessous listent les mêmes variables. L'API **échoue au démarrage** avec un message qui liste chaque variable manquante ou invalide.

Les secrets (les valeurs Stripe, Cloudinary, Google et SMTP, et les mots de passe) sont renseignés par vous, dans `.env` en local, dans `.env.production` sur le serveur, et dans les GitHub Secrets. Ils ne sont jamais commités ni collés nulle part.

| Variable                        | Requise    | Défaut | Description                                                                                                                                  |
| ------------------------------- | ---------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                      | oui        |        | `development`, `test` ou `production`                                                                                                        |
| `PORT`                          | oui        |        | Port HTTP de l'API (`4000` dans `.env.example`)                                                                                              |
| `WEB_ORIGIN`                    | oui        |        | Origine de l'application web, sans chemin ni barre finale. Utilisée pour le CORS, le guard Origin et les liens des e-mails et des URL Stripe |
| `SWAGGER_ENABLED`               | oui        |        | `true` ou `false`. Sert Swagger sur `/api/docs`                                                                                              |
| `DATABASE_URL`                  | oui        |        | URL PostgreSQL. En local, elle doit utiliser les valeurs `POSTGRES_*` ci-dessous                                                             |
| `REDIS_URL`                     | oui        |        | URL Redis, sans chemin ou avec un numéro de base                                                                                             |
| `SMTP_HOST`                     | oui        |        | Serveur de messagerie (`localhost` avec MailHog)                                                                                             |
| `SMTP_PORT`                     | oui        |        | `1025` pour MailHog, `465` pour Gmail                                                                                                        |
| `SMTP_SECURE`                   | oui        |        | `true` pour le port 465, `false` pour MailHog                                                                                                |
| `SMTP_USER`                     | production | vide   | Identifiant SMTP. Obligatoire en production (pas d'envoi sans authentification). À renseigner avec `SMTP_PASS`                               |
| `SMTP_PASS`                     | production | vide   | Mot de passe SMTP (un mot de passe d'application Gmail). À renseigner avec `SMTP_USER`                                                       |
| `MAIL_FROM`                     | oui        |        | Expéditeur, par exemple `Voltix <no-reply@voltix.local>`                                                                                     |
| `JWT_ACCESS_SECRET`             | oui        |        | Signe les jetons d'accès. Au moins 32 caractères                                                                                             |
| `OTP_HMAC_SECRET`               | oui        |        | Clé des hashes des codes à usage unique. Au moins 32 caractères                                                                              |
| `GOOGLE_CLIENT_ID`              | oui        |        | Identifiant client OAuth Google                                                                                                              |
| `GOOGLE_CLIENT_SECRET`          | oui        |        | Secret client OAuth Google                                                                                                                   |
| `GOOGLE_REDIRECT_URI`           | oui        |        | Une page de `WEB_ORIGIN` qui reçoit le code Google                                                                                           |
| `ACCESS_TOKEN_TTL_MINUTES`      | non        | `15`   | 1 à 60                                                                                                                                       |
| `REFRESH_TOKEN_TTL_DAYS`        | non        | `7`    | 1 à 90                                                                                                                                       |
| `BCRYPT_COST`                   | non        | `12`   | 4 à 15. Au moins 12 en production (les tests utilisent un coût bas)                                                                          |
| `CART_TTL_DAYS`                 | non        | `30`   | Durée de vie d'un panier invité                                                                                                              |
| `SHIPPING_FEE_CENTS`            | non        | `490`  | Frais de livraison                                                                                                                           |
| `FREE_SHIPPING_THRESHOLD_CENTS` | non        | `5000` | Sous-total à partir duquel la livraison est gratuite                                                                                         |
| `STRIPE_SECRET_KEY`             | oui        |        | Une clé secrète de **test** (`sk_test_...`). Une clé live est refusée en production                                                          |
| `STRIPE_WEBHOOK_SECRET`         | oui        |        | Le `whsec_...` affiché par `pnpm stripe:listen`, ou celui de l'endpoint du tableau de bord                                                   |
| `CHECKOUT_RESERVATION_MINUTES`  | non        | `30`   | Durée pendant laquelle une commande en attente garde son stock. 30 à 1380 (limites de Stripe)                                                |
| `CLOUDINARY_CLOUD_NAME`         | oui        |        | Depuis le tableau de bord Cloudinary                                                                                                         |
| `CLOUDINARY_API_KEY`            | oui        |        | Depuis le tableau de bord Cloudinary                                                                                                         |
| `CLOUDINARY_API_SECRET`         | oui        |        | Depuis le tableau de bord Cloudinary                                                                                                         |
| `ADMIN_EMAIL`                   | oui        |        | E-mail de l'admin créé par le seed                                                                                                           |
| `ADMIN_PASSWORD`                | oui        |        | Mot de passe de l'admin créé par le seed. Au moins 12 caractères en production                                                               |
| `DEMO_PASSWORD`                 | non        | vide   | Quand il est renseigné, le seed crée aussi 5 clients de démonstration, des commandes et des avis. À laisser vide en production               |

**Lues uniquement par Docker Compose** (pas par l'API) :

| Variable            | Requise | Défaut | Description                                |
| ------------------- | ------- | ------ | ------------------------------------------ |
| `POSTGRES_USER`     | oui     |        | Utilisateur de la base du conteneur local  |
| `POSTGRES_PASSWORD` | oui     |        | Mot de passe de la base du conteneur local |
| `POSTGRES_DB`       | oui     |        | Nom de la base du conteneur local          |

En production, l'API refuse aussi : une clé Stripe live, un `SMTP_USER` vide, un `ADMIN_PASSWORD` de moins de 12 caractères, et un `BCRYPT_COST` inférieur à 12.

## Scripts

Chaque script fonctionne avec `pnpm` sous Windows (cmd.exe) et dans Git Bash. Les scripts dont le nom contient `reset` détruisent des données.

| Script                    | Rôle                                                                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev`                     | Lance l'API en mode watch                                                                                                                                                                             |
| `build`                   | Nettoie `dist/` et compile le projet                                                                                                                                                                  |
| `start`                   | Lance l'API compilée                                                                                                                                                                                  |
| `start:prod`              | Lance l'API compilée avec `NODE_ENV=production`                                                                                                                                                       |
| `worker:dev`              | Lance le worker en mode watch                                                                                                                                                                         |
| `worker:start`            | Lance le worker compilé                                                                                                                                                                               |
| `lint`                    | ESLint                                                                                                                                                                                                |
| `lint:fix`                | ESLint avec corrections                                                                                                                                                                               |
| `format`                  | Prettier                                                                                                                                                                                              |
| `typecheck`               | `tsc --noEmit`                                                                                                                                                                                        |
| `test`                    | Lance tous les tests une fois (Docker doit tourner)                                                                                                                                                   |
| `test:watch`              | Vitest en mode watch                                                                                                                                                                                  |
| `test:cov`                | Lance tous les tests avec le rapport de couverture (écrit dans `coverage/`)                                                                                                                           |
| `test:e2e`                | Lance seulement les tests au niveau HTTP                                                                                                                                                              |
| `test:concurrency`        | Lance une fois la suite de concurrence du stock                                                                                                                                                       |
| `test:concurrency:repeat` | Lance cette suite environ 50 fois                                                                                                                                                                     |
| `test:concurrency:demo`   | Lance la démonstration de concurrence du stock                                                                                                                                                        |
| `db:generate`             | Génère une migration à partir du schéma Drizzle                                                                                                                                                       |
| `db:migrate`              | Applique les migrations à `DATABASE_URL`                                                                                                                                                              |
| `db:migrate:dist`         | Compile, puis applique les migrations avec l'exécuteur compilé que l'image Docker utilise (sans `drizzle-kit`)                                                                                        |
| `db:seed`                 | Compile, puis insère les données de référence, l'admin et, hors production, les produits. Avec `DEMO_PASSWORD`, ajoute des clients, commandes et avis de démonstration. Peut être relancé sans danger |
| `seed:images`             | Envoie des images factices générées à Cloudinary et les rattache aux produits du seed                                                                                                                 |
| `db:studio`               | Ouvre Drizzle Studio (en local uniquement, jamais exposé sur un serveur)                                                                                                                              |
| `openapi:export`          | Compile, puis écrit `openapi.json`                                                                                                                                                                    |
| `audit`                   | `pnpm audit` pour les avis de sévérité haute ou plus. À lancer avec `pnpm run audit`                                                                                                                  |
| `docker:up`               | Démarre Postgres, Redis et MailHog en arrière-plan, et attend leurs contrôles de santé                                                                                                                |
| `docker:down`             | Les arrête en gardant les données                                                                                                                                                                     |
| `docker:logs`             | Suit leurs logs                                                                                                                                                                                       |
| `docker:ps`               | Les liste                                                                                                                                                                                             |
| `docker:reset`            | **Destructif.** Les arrête et supprime leurs volumes (la base de données et les données Redis)                                                                                                        |
| `docker:build`            | Construit l'image de l'API, étiquetée `voltix-api:local`                                                                                                                                              |
| `stripe:listen`           | Transfère les événements de test Stripe vers le webhook local (demande la CLI Stripe)                                                                                                                 |
| `prepare`                 | Installe les hooks Git (Husky). Se lance tout seul après `pnpm install`                                                                                                                               |

Un test vérifie que ce tableau et les `scripts` de `package.json` listent les mêmes noms.

## Installation locale

Prérequis sous Windows avec Git Bash : **Node.js 26.15.0** (la version de `.nvmrc`), **pnpm 12.25.1** (`corepack enable` le choisit depuis `packageManager`), et **Docker Desktop** démarré (pour les conteneurs et pour les tests). Optionnel : la CLI Stripe, pour les paiements.

```bash
# 1. Installer
pnpm install

# 2. Configurer
cp .env.example .env
# Modifiez .env. Choisissez POSTGRES_PASSWORD et mettez le même mot de passe dans DATABASE_URL.
# Générez chaque secret avec :
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
# Nécessaires pour que l'API démarre : JWT_ACCESS_SECRET, OTP_HMAC_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD,
# les valeurs Google, la clé de test Stripe et son secret de webhook, et les trois valeurs Cloudinary.

# 3. Démarrer Postgres, Redis et MailHog
pnpm docker:up

# 4. Créer les tables, puis les données
pnpm db:migrate
pnpm db:seed
pnpm seed:images      # optionnel : demande les valeurs Cloudinary

# 5. Lancer l'API et, dans un second terminal, le worker
pnpm dev
pnpm worker:dev
```

L'API répond sur <http://localhost:4000/api/v1/health>. Avec `SWAGGER_ENABLED=true`, Swagger est sur <http://localhost:4000/api/docs>. Les e-mails envoyés en local apparaissent dans MailHog sur <http://localhost:8025>.

Renseignez `DEMO_PASSWORD` avant `pnpm db:seed` pour obtenir 5 clients de démonstration, 35 commandes de démonstration dans tous les statuts et 40 avis. L'admin peut se connecter avec `ADMIN_EMAIL` et `ADMIN_PASSWORD`.

Le worker est nécessaire pour les e-mails (codes de vérification, confirmations) et pour l'expiration des commandes non payées. Sans lui, l'API tourne quand même, mais ces tâches attendent dans Redis.

## Docker

`compose.dev.yml` (projet `voltix`) définit les services locaux. Chaque port est lié à `127.0.0.1` uniquement.

| Service    | Image                    | Ports                             | Notes                                           |
| ---------- | ------------------------ | --------------------------------- | ----------------------------------------------- |
| `postgres` | `postgres:18-alpine`     | 5432                              | Données dans le volume `postgres_data`          |
| `redis`    | `redis:8-alpine`         | 6379                              | AOF activé, données dans le volume `redis_data` |
| `mailhog`  | `mailhog/mailhog:v1.0.1` | 1025 (SMTP), 8025 (interface web) | Capture tous les e-mails, n'en envoie aucun     |

Le `Dockerfile` construit l'image de production en plusieurs étapes (base Node 26.15.0, dépendances installées depuis le lockfile, dépendances de production seulement dans la dernière étape, exécution avec l'utilisateur non privilégié `node`). La même image lance l'API (`node dist/main.js`) et le worker (autre commande). Elle contient aussi les migrations SQL, appliquées par `node dist/database/migrate.js` (l'image n'a pas `drizzle-kit`). `pnpm docker:build` la construit sous le nom `voltix-api:local`. Sur `main`, quand la CI est verte, le workflow `Publish image` la pousse vers GitHub Container Registry sous le nom `ghcr.io/sauravbarua/voltix-api`, avec pour étiquettes les 12 premiers caractères du SHA du commit et `latest`. Le paquet est public : il ne contient que du code, jamais de secret. L'API et le worker ne sont pas démarrés par `docker:up` ; lancez-les avec `pnpm dev` et `pnpm worker:dev`.

## Tests, couverture et CI

```bash
pnpm test               # tout, une fois
pnpm test:e2e           # tests au niveau HTTP seulement
pnpm test:concurrency   # courses sur le stock
pnpm test:cov           # avec le rapport de couverture
```

- **Docker doit tourner.** Les tests d'intégration et de bout en bout démarrent des conteneurs PostgreSQL et Redis jetables avec Testcontainers et appliquent les vraies migrations. Le premier lancement télécharge les images. Il n'y a aucune base simulée.
- Les tests unitaires sont à côté du code (`*.spec.ts`). Les tests d'intégration (`*.int.spec.ts`) et de bout en bout (`*.e2e.spec.ts`) sont sous `test/`, avec des factories qui insèrent des lignes directement et des helpers qui créent des jetons avec le vrai `TokenService`.
- Des messages comme `connect ECONNREFUSED 127.0.0.1:1` dans la sortie sont normaux : certains tests pointent l'application vers un port fermé exprès, pour vérifier son comportement quand un service est en panne.
- Stripe est remplacé par un faux dans les tests. Les tests du webhook signent leurs charges avec l'utilitaire de test de Stripe.
- Des tests vérifient aussi ce README et sa version anglaise : les tableaux des variables d'environnement et des scripts.

**Couverture.** `pnpm test:cov` affiche un résumé et écrit un rapport HTML dans `coverage/` (ignoré par Git). Aucun seuil n'est imposé.

**CI** (`.github/workflows/ci.yml`) tourne à chaque push sur `main`, sur les pull requests, et chaque lundi :

- `check` : installation depuis le lockfile, lint, vérification des types, `pnpm test:cov` (le runner a Docker, donc Testcontainers fonctionne), et envoi du rapport de couverture comme artefact.
- `audit` : `pnpm run audit`, qui échoue sur les avis de sévérité haute ou plus.

Node vient de `.nvmrc` et pnpm du champ `packageManager`, donc la CI ne peut pas s'écarter des versions locales.

## Postman

`postman/voltix-api.postman_collection.json` est une collection complète avec ses variables.

1. Importez-la dans Postman.
2. Renseignez les variables d'identifiants (elles sont vides au départ et jamais commitées) : les e-mails et mots de passe du client et de l'admin.
3. Lancez **Login (customer)** et **Login (admin)** dans le dossier `Auth`. Leurs scripts lisent `access_token` dans l'en-tête `Set-Cookie` et le stockent dans `customerToken` et `adminToken`. Les dossiers `Customer` et `Admin` les utilisent comme jetons Bearer.
4. Les autres requêtes stockent `categorySlug`, `brandSlug`, `productSlug`, `variantId`, `cartItemId`, `addressId`, `orderId` et `reviewId` quand elles les lisent ou les créent.

`baseUrl` contient déjà `/api/v1`. Chaque requête envoie `Origin: {{origin}}` (`http://localhost:3000`), que le guard Origin exige pour les requêtes avec cookie. Les requêtes du panier invité utilisent le stock de cookies de Postman pour `cart_token`. Les requêtes d'envoi de fichier utilisent du form-data avec `image` (File) et `data` (Text, une chaîne JSON).

## Notes de sécurité

- Les secrets ne sont que dans `.env` (ignoré), `.env.production` sur le serveur, et les GitHub Secrets. `.env.example` ne contient que des valeurs fictives.
- Les logs sont masqués : cookies, `Authorization`, signature Stripe, `Set-Cookie`, mots de passe et codes à usage unique. L'URL d'une requête voit ses valeurs `code`, `state` et `token` retirées (le callback Google porte un code). Les charges Stripe ne sont jamais journalisées, seulement l'identifiant et le type de l'événement. Un test vérifie le logger avec de vrais secrets.
- Les erreurs de connexion Google sont journalisées sans le jeton ni le texte de charge que la bibliothèque met dans ses messages.
- Les envois de fichiers sont limités à 2 Mo et aux formats JPEG, PNG, WebP et AVIF, vérifiés par leurs **premiers octets** et non par le type déclaré.
- `pnpm run audit` contrôle les dépendances. À la date de rédaction (décembre 2026), il signale quelques avis de sévérité faible ou modérée, tous dans des dépendances de développement (Testcontainers et la CLI Nest), et aucun dans les dépendances de production (`pnpm audit --prod`).
- L'API fait confiance à exactement un reverse proxy (`trust proxy` vaut 1), donc les limites de débit utilisent l'adresse du visiteur dans `X-Forwarded-For`. Le port de l'API n'est jamais publié : un client qui l'atteindrait directement pourrait falsifier cet en-tête.

## Limites

- **Les paiements sont en mode test Stripe uniquement.** Aucun argent réel ne bouge, et l'API refuse une clé live en production.
- **France uniquement** (France métropolitaine) : codes postaux et numéros de téléphone français, une seule devise (EUR), une seule langue.
- **Pas de remboursement ni d'annulation de commandes payées depuis l'admin.** Le seul remboursement est automatique : un paiement qui arrive après l'expiration de la commande et dont le stock n'est plus disponible.
- Le suivi est un transporteur et un numéro en texte libre. Il n'y a aucune intégration de transporteur.
- Non développé : codes promo, listes de souhaits, points relais, retours et garanties, questions-réponses sur les produits, paiement invité, double authentification, newsletters, plusieurs devises ou langues.
- Les commandes ne peuvent pas être modifiées après le paiement.

## Dépannage

| Symptôme                                                                 | Cause et correction                                                                                                                                                                                                        |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Invalid environment configuration:` au démarrage                        | Le message liste chaque variable manquante ou invalide. Corrigez-les dans `.env`. En production, une clé Stripe live, un `SMTP_USER` vide, un mot de passe admin court ou un `BCRYPT_COST` bas sont refusés volontairement |
| `Unsupported engine` ou une erreur de version de pnpm à l'installation   | `engine-strict` est activé. Utilisez Node 26.15.0 et pnpm 12.25.1 (`corepack enable`)                                                                                                                                      |
| `POSTGRES_PASSWORD` n'est pas défini, avec `docker:up`                   | Copiez `.env.example` vers `.env` et renseignez les trois valeurs `POSTGRES_*`                                                                                                                                             |
| Connexion à Postgres impossible                                          | `pnpm docker:ps` doit montrer les services en bonne santé. `DATABASE_URL` doit utiliser les mêmes utilisateur, mot de passe et base que les valeurs `POSTGRES_*`                                                           |
| Port 5432, 6379, 1025 ou 8025 déjà utilisé                               | Un autre Postgres, Redis ou MailHog tourne. Arrêtez-le, ou changez la redirection de port dans `compose.dev.yml`                                                                                                           |
| `relation ... does not exist`                                            | Les migrations n'ont pas été appliquées : `pnpm db:migrate`                                                                                                                                                                |
| Les tests échouent au démarrage avec une erreur Docker                   | Docker Desktop n'est pas lancé. Démarrez-le et relancez les tests                                                                                                                                                          |
| Le premier lancement des tests est très lent                             | Il télécharge les images Postgres et Redis. Les suivants ne font que démarrer des conteneurs                                                                                                                               |
| `403` sur chaque `POST` depuis Postman ou l'application web              | Le guard Origin. Envoyez `Origin: http://localhost:3000` (la valeur de `WEB_ORIGIN`)                                                                                                                                       |
| `403 EMAIL_NOT_VERIFIED` à la connexion                                  | Vérifiez l'e-mail avec le code (MailHog le montre), ou lancez le seed avec `DEMO_PASSWORD` pour avoir des clients de démonstration vérifiés                                                                                |
| Aucun e-mail n'arrive                                                    | Le worker ne tourne pas (`pnpm worker:dev`), ou MailHog est arrêté. Consultez <http://localhost:8025>                                                                                                                      |
| Le webhook Stripe répond `400`                                           | Le secret de signature est faux ou périmé. Relancez `pnpm stripe:listen`, copiez le nouveau `whsec_...` dans `.env` et relancez l'API                                                                                      |
| Une commande reste `PENDING_PAYMENT` après paiement                      | Le webhook n'est pas arrivé : `pnpm stripe:listen` doit tourner avec le bon secret                                                                                                                                         |
| Le paiement répond `422` ou `400` à propos de la durée de réservation    | `CHECKOUT_RESERVATION_MINUTES` est inférieur à 30, le minimum de Stripe                                                                                                                                                    |
| `ERROR [ReconciliationService] Stock mismatch ...` dans le log du worker | Le `stock_available` d'une variante diffère de ses mouvements. La tâche ne modifie jamais le stock. Examinez les `stock_movements` de la variante et corrigez avec un ajustement                                           |
| `bcrypt` ne se compile pas à l'installation                              | pnpm bloque les scripts de build par défaut. `bcrypt` doit figurer dans la liste autorisée des réglages du workspace                                                                                                       |
| `pnpm audit` dans un script ne fait rien d'utile                         | `pnpm audit` est une commande intégrée. Lancez le script avec `pnpm run audit`                                                                                                                                             |

## Organisation du projet et conventions

```
src/
  main.ts  worker.ts  openapi-export.ts  app.module.ts  worker.module.ts  configure-app.ts
  config/            env.schema.ts  app.config.ts
  common/            decorators  guards  filters  errors  logging  ...
  database/          schema/  migrations/  seeds/
  infrastructure/    redis  queues  mail  assets  payments  housekeeping
  modules/           auth  users  addresses  brands  categories  admin-catalog  products
                     catalog  search  inventory  cart  checkout  orders  invoices
                     webhooks  reviews  dashboards  reconciliation  health
test/                factories  helpers  integration  e2e  fixtures
postman/             voltix-api.postman_collection.json
.github/workflows/   ci.yml
Dockerfile  compose.dev.yml  .npmrc  .nvmrc  openapi.json
```

- Les fichiers sont en kebab-case avec un suffixe de rôle (`inventory.service.ts`, `orders.table.ts`, `*-admin.controller.ts`). Le code est en camelCase, le SQL en snake_case, les variables d'environnement en `UPPER_SNAKE_CASE`.
- Les montants sont toujours en centimes entiers. Les dates sont stockées en UTC et converties en `Europe/Paris` seulement en bordure.
- Les commits suivent Conventional Commits (`type(scope): sujet`), vérifiés par commitlint. Les lignes du corps restent sous 100 caractères.
- Le contrat d'API est figé. Un manque découvert pendant la construction de l'application web se corrige dans un correctif d'API distinct et nommé, avec ses propres tests, sa mise à jour Postman et son commit.
