# Déploiement de JOBLINK

Cible : **GitHub → Vercel** (application) + **Supabase Cloud** (données). Région conseillée : Europe de l'Ouest (Paris / Francfort), la plus proche de l'Afrique de l'Ouest parmi les régions disponibles. `vercel.json` fixe la région Vercel à `cdg1` (Paris).

## 1. Projet Supabase

1. Créez un projet sur https://supabase.com (plan Pro recommandé en production : sauvegardes quotidiennes, pas de mise en veille).
2. **Database → Extensions** : PostGIS est activé par la migration 001 (aucune action manuelle normalement).
3. Appliquez les migrations depuis votre poste :
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push
   ```
   Alternative : copier-coller chaque fichier de `supabase/migrations/` dans le SQL Editor, **dans l'ordre**.
4. **N'exécutez pas** `supabase/seed.sql` en production (données de démonstration).
5. **Project Settings → API** : récupérez `URL`, `anon key` et `service_role key`.

### Authentification (Authentication → Settings)
- *Site URL* : `https://votre-domaine.bj`
- *Redirect URLs* : `https://votre-domaine.bj/auth/confirm` (+ l'URL de préproduction Vercel)
- *Email confirmations* : activé · *Secure password change* : activé
- *Password requirements* : minuscule, majuscule, chiffre, symbole ; longueur minimale 10
- *Rate limits* : laissez les valeurs par défaut ou plus strictes
- *Email Templates* : collez le contenu de `supabase/templates/*.html` (logo JOBLINK, bouton + code à 6 chiffres, liens `token_hash` compatibles SSR) :
  | Modèle Supabase | Fichier | Objet conseillé |
  |---|---|---|
  | Confirm signup | `confirmation.html` | Bienvenue sur JOBLINK — confirmez votre adresse e-mail |
  | Reset password | `recovery.html` | Réinitialisez votre mot de passe JOBLINK |
  | Change email address | `email_change.html` | Confirmez votre nouvelle adresse e-mail JOBLINK |
  | Magic link | `magic_link.html` | Votre lien de connexion JOBLINK |

### E-mails (confirmation d'inscription, reçus de paiement)
L'expéditeur intégré de Supabase n'écrit qu'aux membres de l'équipe du projet : un **SMTP personnalisé est obligatoire** pour que les inscrits reçoivent l'e-mail de confirmation.

**Option sans nom de domaine — Gmail (recommandée pour démarrer, ~500 e-mails/jour)**
1. Sur le compte Google qui enverra les e-mails : activez la *Validation en deux étapes*, puis créez un **mot de passe d'application** (https://myaccount.google.com/apppasswords, nom « JOBLINK »). Notez les 16 caractères.
2. Supabase → *Authentication → Emails → SMTP Settings* → *Enable custom SMTP* :
   hôte `smtp.gmail.com`, port `465`, utilisateur = adresse Gmail, mot de passe = mot de passe d'application,
   expéditeur = la même adresse Gmail, nom de l'expéditeur `JOBLINK`.
3. Supabase → *Authentication → Sign In / Providers → Email* : activez **Confirm email**.
4. Reçus de paiement et formulaire de contact (envoyés par l'application) — **en place** : relais Supabase.
   Supabase → *Edge Functions → Secrets* : `SMTP_PASS` = le même mot de passe d'application ; fonction `send-email`
   (`supabase/functions/send-email`). Vercel : `EMAIL_RELAY=supabase`, `CONTACT_INBOX=<adresse>`.
   Le mot de passe n'est jamais stocké dans Vercel. (Alternative : `SMTP_HOST/PORT/USER/PASS` directement dans Vercel.)
   ⚠️ Un mot de passe d'application Gmail fait 16 lettres ; le mot de passe normal du compte est refusé
   (« 534 Application-specific password required »).

**Option avec nom de domaine — Resend** : vérifiez le domaine (SPF/DKIM), SMTP Supabase `smtp.resend.com` / `465` / utilisateur `resend` / clé API ; côté Vercel `RESEND_API_KEY` et `EMAIL_FROM="JOBLINK <no-reply@votre-domaine.bj>"`.

### Connexion avec Google
1. https://console.cloud.google.com → nouveau projet « JOBLINK » → *API et services → Écran de consentement OAuth* : type **Externe**, nom « JOBLINK », logo `public/logos/joblink-512.png`, e-mail d'assistance, domaine `joblink-benin.vercel.app` ; champs d'application `email`, `profile`, `openid` ; **publiez** l'application (statut « En production »).
2. *Identifiants → Créer des identifiants → ID client OAuth* → *Application Web* :
   - Origines JavaScript autorisées : `https://joblink-benin.vercel.app`
   - URI de redirection autorisés : `https://<ref>.supabase.co/auth/v1/callback`
3. Supabase → *Authentication → Sign In / Providers → Google* : activez, collez l'**ID client** et le **code secret client**, enregistrez.
4. Supabase → *Authentication → URL Configuration* : *Site URL* `https://joblink-benin.vercel.app`, *Redirect URLs* `https://joblink-benin.vercel.app/auth/confirm**`.
5. Le bouton « Continuer avec Google » s'active tout seul sur `/login` et `/register` (vérification toutes les 5 min). Un compte Google complète ensuite son profil (rôle, téléphone, ville, CGU) sur `/onboarding`. Google vérifiant déjà l'adresse, aucun e-mail de confirmation n'est envoyé dans ce cas.

### Premier administrateur
Inscrivez-vous normalement sur le site, confirmez l'e-mail, puis dans le SQL Editor :
```sql
select public.grant_admin('votre-email@exemple.com');
```
La fonction n'est exécutable que par le propriétaire de la base / `service_role` : aucun utilisateur ne peut s'auto-promouvoir.

## 2. Vercel

1. Poussez le dépôt sur GitHub, puis *Add New Project* sur Vercel (framework détecté : Next.js).
2. Variables d'environnement (Production + Preview) : voir `.env.example`.
   - `NEXT_PUBLIC_SITE_URL=https://votre-domaine.bj`
   - `APP_ENV=production` en production (**interdit le mode sandbox**), `staging` en préproduction
   - `SUPABASE_SERVICE_ROLE_KEY` : **non préfixée** `NEXT_PUBLIC_`, jamais exposée au navigateur
   - `CRON_SECRET` : chaîne aléatoire (`openssl rand -hex 32`) — Vercel l'envoie au cron `/api/cron/purge`
3. Déployez. Vérifiez `/admin/settings` → « État de la configuration ».

## 3. Nom de domaine
Vercel → *Settings → Domains* → ajoutez `votre-domaine.bj` et `www.votre-domaine.bj`, configurez les DNS indiqués (A / CNAME). HTTPS est automatique. Mettez ensuite à jour `NEXT_PUBLIC_SITE_URL`, la *Site URL* et les *Redirect URLs* Supabase.

## 4. Paiements et webhooks
Voir [PAYMENTS.md](PAYMENTS.md). URL de webhook à déclarer chez le prestataire :
- SasPay : `https://votre-domaine.bj/api/webhooks/payments/saspay`
- FedaPay : `https://votre-domaine.bj/api/webhooks/payments/fedapay`

## 5. Sauvegardes
- **Supabase Pro** : sauvegardes quotidiennes automatiques (7 jours) ; activez le *Point-in-Time Recovery* pour une reprise à la seconde.
- Sauvegarde logique supplémentaire hebdomadaire (hors Supabase) :
  ```bash
  pg_dump "$SUPABASE_DB_URL" --no-owner --format=custom -f joblink-$(date +%F).dump
  ```
  Stockez-la chiffrée hors de la plateforme (ex. bucket S3 avec rétention).
- **Storage** : les fichiers ne sont pas inclus dans `pg_dump` ; synchronisez périodiquement les buckets (`supabase storage cp -r`).
- **Testez la restauration** chaque trimestre sur un projet de préproduction.

## 6. Maintenance
| Fréquence | Tâche |
|---|---|
| Quotidien (auto) | Cron `/api/cron/purge` : rate limits expirés, notifications lues > 180 j, webhooks > 400 j |
| Hebdomadaire | Admin : litiges ouverts, signalements, vérifications, versements en attente (`/admin/transactions?payout=pending`) |
| Hebdomadaire | Supabase → *Advisors* (sécurité et performance) |
| Mensuel | `npm outdated` puis mises à jour mineures, `npm audit` ; relancer `npm run check` et `npm run test:e2e` |
| Mensuel | Vérifier les journaux d'activité (`/admin/audit-logs`) et les webhooks en erreur (`/admin/settings`) |
| Trimestriel | Test de restauration de sauvegarde ; rotation des secrets (webhook, cron, service_role si suspicion) |

### Évolutions de schéma
Créez toujours une **nouvelle** migration horodatée dans `supabase/migrations/` (ne modifiez jamais une migration déjà appliquée), testez-la avec `npm run test:db`, puis `supabase db push`. Pensez à accorder explicitement les privilèges aux nouvelles tables/fonctions : les privilèges par défaut sont révoqués (migration 007).

### Internationalisation (anglais)
Tous les textes sont en français dans les composants ; la colonne `profiles.locale` (`fr`/`en`) est prévue. Pour ajouter l'anglais : introduire `next-intl`, extraire les chaînes dans `messages/fr.json` / `en.json`, et traduire `src/lib/errors.ts`.

### Extension à d'autres pays
Activez le pays dans `src/lib/maps/places.ts` (`enabled: true`), ajoutez ses villes, puis vérifiez le prestataire de paiement compatible (XOF pour le Togo, le Niger et le Burkina Faso ; NGN pour le Nigeria nécessitera une colonne de devise multi-valeurs).
