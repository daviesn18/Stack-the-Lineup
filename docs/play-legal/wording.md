# Website wording for the Android app

Draft. Nothing here is live. The edits were made against the live site (`origin/main`, 314b18c).

- **Now** (`website.patch`): publish before the Android app goes to Google for review. Set "Last updated" on the privacy policy and terms to that day.
- **Later** (`website-play-billing.patch`, on top of the first): only if Pro is ever sold through Google Play.

## Now

### Pages the app opens

The Android app opens the privacy policy and terms with `?view=app`. That view hides the menus and footer, and turns links to our own pages into plain text, because Google doesn't let the app link to a page that leads to buying Pro elsewhere. Everyone else sees the normal pages.

### Privacy Policy

**6. Analytics**

Before:

> Apple may provide us with anonymized, aggregated diagnostic reports.

After:

> Apple or Google may provide us with anonymized, aggregated diagnostic reports.

**7. AI Coaching Insights**

Before:

> Coaching Insights and the natural-language parsing used for Auto-Fill are available on iPhone and iPad and are processed entirely on your device using Apple Intelligence. Your roster and game history are not transmitted to us or to any third-party artificial intelligence service in connection with these features.

After:

> On iPhone and iPad, Coaching Insights and the natural-language parsing used for Auto-Fill are processed entirely on your device using Apple Intelligence. On the web and Android, Coaching Insights is not available, and the instructions you type for Auto-Fill are read by the App itself on your device, without artificial intelligence. Your roster, game history, and Auto-Fill instructions are not transmitted to any third-party artificial intelligence service in connection with these features.

**8. Schedule Import**

Before:

> On the web and Android, our server retrieves it for you.

After:

> On the web and Android, our server retrieves it for you. If you choose a calendar file instead of a link, the App reads the file on your device.

**11. Third-Party Service Providers**

Before:

> Google sign-in, if you choose it, and push notification delivery on Android;

After:

> Google sign-in, if you choose it, and, on Android, app distribution and push notification delivery;

### Terms of Service

**5. Subscription and Billing Terms**

Before:

> , not to Apple.

After:

> , not to Apple or Google.

**8. Acceptable Use**

Before:

> permitted by the App Store's terms of service or applicable law

After:

> permitted by the terms of service of the app store you downloaded it from or applicable law

**13. Apple as Third-Party Beneficiary**

Before:

> 13. Apple as Third-Party Beneficiary

After:

> 13. Apple as Third-Party Beneficiary
> This Section applies if you downloaded the App from the App Store.

### Support page

**Pro**

Added:

> Pro isn't sold in the Android app. Buy it on the web with the same account, and it works on your Android phone too.

## Later

"Before" is the wording on the live site today.

### Privacy Policy

**9. Purchases**

Before:

> is sold through Apple's App Store and on the web at app.stackthelineup.com.

After:

> is sold through Apple's App Store, through Google Play, and on the web at app.stackthelineup.com.

**9. Purchases**

Before:

> - App Store purchases are processed by Apple.

After:

> - App Store purchases are processed by Apple.
> - Google Play purchases are processed by Google.

**9. Purchases**

Before:

> to keep track of Pro purchases from both places, so that Pro bought in one works in the other.

After:

> to keep track of Pro purchases from all of these places, so that Pro bought in one works in the others when you sign in to the same account.

**9. Purchases**

Before:

> the privacy policies of Apple,

After:

> the privacy policies of Apple, Google,

**11. Third-Party Service Providers**

Before:

> Google LLC: Google sign-in, if you choose it, and push notification delivery on Android;

After:

> Google LLC: Google sign-in, if you choose it, and, on Android, app distribution, in-app purchases, and push notification delivery;

**14. Your Choices and Controls**

Before:

> Restoring an App Store purchase on a new device restores

After:

> Restoring an App Store or Google Play purchase on a new device restores

### Terms of Service

**5. Subscription and Billing Terms**

Before:

> Pro is offered through Apple's App Store and on the web

After:

> Pro is offered through Apple's App Store, through Google Play, and on the web

**5. Subscription and Billing Terms**

Before:

> The following terms apply to subscriptions purchased on the web:

After:

> The following terms apply to subscriptions purchased through Google Play:
> - Payment will be charged to your Google Play account when you confirm the purchase, or, if a free trial applies, at the conclusion of the trial period.
> - Your subscription renews automatically each year, and your Google Play account will be charged at the start of each new period, unless you cancel before then.
> - You may manage or cancel your subscription at any time in Google Play, at play.google.com/store/account/subscriptions. Cancellation prevents future renewals, and you keep Pro until the end of the period you have paid for. Uninstalling the App does not cancel your subscription.
> - If you cancel during a free trial, you will not be charged.
> - Current pricing is displayed in the App prior to purchase. If pricing changes, Google Play will provide notice and, where required, request your confirmation before the change takes effect.
> - Within forty-eight (48) hours of a purchase, you may request a refund from Google Play. After that, refund requests should be directed to us at support@stackthelineup.com. Except where the law requires it, we do not refund the unused portion of a period.
> The following terms apply to subscriptions purchased on the web:

### Support page

**Pro**

Before:

> Manage or cancel your subscription

After:

> Pro bought on Android is tied to your Stack the Lineup account too. Sign in with the same account on any device and it's there. If Pro is missing on your Android phone, open the Pro screen and tap Restore purchase.
> Manage or cancel your subscription

**Manage or cancel**

Before:

> Bought on the web: sign in

After:

> Bought on Android: go to play.google.com/store/account/subscriptions, choose Stack the Lineup, then cancel. Uninstalling the app doesn't cancel it.
> Bought on the web: sign in

**Manage or cancel**

Before:

> Either way, canceling

After:

> Wherever you bought it, canceling

**Refunds**

Before:

> sign in with your Apple ID. If you bought Pro on the web, email

After:

> sign in with your Apple ID. If you bought Pro on Android, you can ask Google Play for a refund within 48 hours. After that, or if you bought Pro on the web, email

### Delete account page

**Cancel Pro first**

Before:

> - Bought on the web:

After:

> - Bought on Android: go to play.google.com/store/account/subscriptions, choose Stack the Lineup, then cancel. Uninstalling the app doesn't cancel it.
> - Bought on the web:

**Cancel Pro first**

Before:

> Only you can cancel one billed by Apple.

After:

> Only you can cancel one billed by Apple. You can cancel one billed by Google Play yourself too, even after the account is deleted.

**What isn't erased**

Before:

> Apple or Stripe keeps a record

After:

> Apple, Google or Stripe keeps a record
