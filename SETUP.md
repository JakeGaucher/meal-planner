# Setup, once (v0.3.0)

About 15 minutes on a computer. Nothing here should ask for a payment card. Never put a password in a chat or in this repository.

## 1. Create the Firebase project

1. Open <https://console.firebase.google.com> and create a new project just for this app. Google Analytics isn't needed.
2. **Firestore:** open Firestore, choose **Create database**, keep the default database name, and choose **production mode**.
   For the location, choose the region nearest to you, such as `us-west1` (Oregon) or `northamerica-northeast2` (Toronto). It can't be changed later.
3. **Sign-in:** open Authentication, choose **Get started**, and turn on **Email/Password**. Leave the email link option off.
4. **Accounts:** in Authentication, open **Users** and add one for each of you. Use long passwords, and save them in your password manager.
5. **Close sign-ups:** in Authentication, open **Settings**, then **User actions**, and clear **Enable create (sign-up)**. The wording may differ slightly. The rules in the next step protect your data either way.

## 2. Lock the data to your two accounts

1. In Authentication > **Users**, copy the **User UID** of each account.
2. In Firestore > **Rules**, replace everything with the contents of `firestore.rules`.
3. Replace `FIRST_USER_ID` and `SECOND_USER_ID` with the two UIDs, keeping the quote marks, then choose **Publish**.

To add another person later, create their account and add their UID to that list.

### Updating from v0.1 to v0.2 or v0.3

The recipe book and the week need two more names in the published rules. Skip this if you already did it for v0.2. In Firestore > **Rules**, find the line with `collection in`, make it read as below, then choose **Publish**. Leave the two UIDs as they are.

    allow read, write: if allowed() && collection in ['stores', 'ingredients', 'items', 'recipes', 'meals'];

Until then the groceries work as before, and the Week and Recipes tabs show a reminder.

## 3. Connect the app to the project

1. In **Project settings > Your apps**, add a **Web** app. Don't turn on Firebase Hosting.
2. Copy `apiKey`, `authDomain`, `projectId` and `appId` into `config.js`. These settings identify the project and are safe to publish.

## 4. Publish on GitHub Pages

1. The code needs to be on `main` in a **public** repository, with `config.js` filled in.
2. In the repository, open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.
3. Wait for the deployment to finish in the **Actions** tab, then open the address it shows.

## 5. On each iPhone

1. Open the address in Safari, then choose **Share > Add to Home Screen**.
2. Open the app **from the Home Screen icon** and sign in there. Signing in through Safari first doesn't count, because the installed app keeps its own sign-in.

## Check on the real phones

- [ ] An item added on one phone appears on the other
- [ ] Close the app fully and reopen it: still signed in
- [ ] In airplane mode, open the app, tick something, then turn airplane mode off: the tick reaches the other phone
- [ ] Paste your current list from Notes
- [ ] Settings > Export everything opens the share sheet and saves a file
