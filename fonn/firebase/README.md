# Leaderboard and accounts

Fönn keeps accounts, saved games and the leaderboard in Firebase (the free Spark plan is enough).
While `js/firebase-config.js` is `null` the game runs without it: riders are kept on the device and the leaderboard says it isn't open.

1. Make a project at https://console.firebase.google.com (Analytics is not needed).
2. Build → Authentication → Sign-in method: turn on **Google** and **Email/Password**. Under Settings → Authorised domains add `einarkari.com`.
3. Build → Firestore Database → Create database (production mode, a European location). Under Rules, paste `firestore.rules` and publish.
4. Project settings → Your apps → Web app: copy the `firebaseConfig` object into `js/firebase-config.js`. It is meant to be public; the rules are what protect the data.
