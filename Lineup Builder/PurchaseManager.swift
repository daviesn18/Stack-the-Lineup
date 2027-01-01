import StoreKit
import SwiftUI
import Combine
import Supabase
import os

// MARK: - PurchaseManager
// Handles the "Stack the Lineup Pro" entitlement.
//
// Pro can be held two ways, and either one grants full Pro:
//   1. Legacy one-time purchase — the non-consumable com.stackthelineup.pro,
//      sold at $4.99 before the subscription move. These buyers are grandfathered
//      into full Pro permanently; they are never asked to subscribe.
//   2. Active subscription — the auto-renewable product sold going forward.
//   3. Pro on the coach's account (AccountPro): bought on the web, or under
//      another Apple ID, and recorded by the revenuecat-webhook. Signed-in
//      coaches only; signed out, Pro comes from StoreKit alone, as before.
//
// The legacy clause (1) is a hard product requirement: anyone who paid the
// one-time fee keeps every Pro feature, including features shipped after the
// subscription launch. See checkEntitlement() and PurchaseManagerTests.

@MainActor
class PurchaseManager: ObservableObject {

    // Legacy one-time non-consumable. Still honored forever for grandfathering.
    // `nonisolated` so the nonisolated `productGrantsPro` / `isProNow` (which run
    // off the main actor for background-launched App Intents) can read them.
    nonisolated static let legacyProProductID = "com.stackthelineup.pro"

    // Auto-renewable subscription sold going forward.
    nonisolated static let subscriptionProductID = "com.stackthelineup.pro.yearly"

    /// Three states, because "not Pro" and "we haven't asked yet" are different
    /// facts and treating them as one shows a paying coach a paywall.
    ///
    /// StoreKit answers asynchronously, so every cold launch begins in
    /// `.undetermined` — including for someone who has paid. Before this
    /// existed, `isPro` simply started `false`, and `GameLogsView` read that as
    /// "locked" and auto-presented the paywall 0.35s later. On a fast launch
    /// StoreKit usually beat the timer; on a slow or offline one it didn't.
    enum ProStatus: Equatable {
        /// StoreKit hasn't answered yet. NOT the same as `.free`.
        case undetermined
        case pro
        case free

        /// Unlock a paid feature? Only on a confirmed entitlement.
        var grantsPro: Bool { self == .pro }

        /// Safe to show a paywall or a locked screen? Not until we've asked.
        var isResolved: Bool { self != .undetermined }
    }

    @Published private(set) var status: ProStatus = .undetermined

    /// True only once StoreKit has confirmed Pro. Stays `false` while
    /// `.undetermined`, which is the safe direction for *unlocking* — a feature
    /// should never open before the entitlement is known.
    ///
    /// It is the wrong test for *locking*. Anything that shows a paywall, a
    /// locked screen, or an upsell must check `isResolved` first, or it will
    /// show it to someone who has already paid. The many cosmetic uses of this
    /// property (tinting a button blue rather than grey) are fine as they are —
    /// a few hundred milliseconds of grey is invisible, a paywall is not.
    var isPro: Bool { status.grantsPro }

    /// False only during the launch window before StoreKit answers. Gate
    /// paywalls and locked states on this; see `isPro`.
    var isResolved: Bool { status.isResolved }

    /// True only once StoreKit has answered *and* the answer was "not Pro" —
    /// the one state in which a paywall, locked screen, upsell or PRO badge may
    /// be shown.
    ///
    /// This exists so the correct test for *locking* is also the shortest one
    /// to write. `!isPro` is the natural thing to reach for and it is wrong: it
    /// is also true while `.undetermined`, so every `if !isPro { paywall }` is
    /// a paywall waiting to be shown to a coach who has already paid.
    var showsLockedUI: Bool { status == .free }

    @Published var subscriptionProduct: Product? = nil
    @Published var purchaseError: String? = nil
    @Published var isLoading: Bool = false

    /// True when the current Apple Account is eligible for the introductory
    /// free trial. A coach who already used and cancelled the trial is not,
    /// so the CTA and legal copy must not promise a trial they won't get.
    @Published var isEligibleForIntroOffer: Bool = true

    var lastPaywallSource: String = "unknown"

    /// Long-lived task that watches for entitlement changes during the session
    /// (renewals, expirations, billing failures, refunds, family-sharing changes).
    /// Without this, a lapsed subscription would keep Pro until the app relaunched.
    private var updatesListener: Task<Void, Never>? = nil

    init() {
        updatesListener = Task { [weak self] in
            for await update in Transaction.updates {
                guard let self else { continue }
                if case .verified(let tx) = update {
                    await tx.finish()
                }
                // Any transaction change can grant or revoke access — re-derive
                // from the current entitlement set rather than trusting the delta.
                await self.checkEntitlement()
            }
        }
    }

    deinit {
        updatesListener?.cancel()
    }

    // MARK: - Entitlement Check
    // Order matters only for short-circuiting; both paths grant full Pro.

    /// Whether a product ID grants Pro. The legacy non-consumable is included
    /// here permanently — that inclusion is the grandfathering guarantee for
    /// $4.99 buyers, and removing it would silently revoke their access.
    /// Covered by PurchaseManagerEntitlementTests.
    nonisolated static func productGrantsPro(_ productID: String) -> Bool {
        productID == legacyProProductID || productID == subscriptionProductID
    }

    /// Re-derives Pro straight from StoreKit, with no PurchaseManager instance.
    ///
    /// App Intents run outside the SwiftUI environment and cannot reach the
    /// `@EnvironmentObject` PurchaseManager, so they gate on this instead.
    /// `nonisolated` so a background-launched intent doesn't have to hop to the
    /// main actor just to read an entitlement.
    ///
    /// `checkEntitlement()` delegates here so the grandfathering rule has exactly
    /// one implementation — two copies would eventually disagree, and the copy
    /// that drifted would silently revoke Pro from a $4.99 buyer.
    nonisolated static func isProNow() async -> Bool {
        #if DEBUG
        // Test-only override, set by the DEBUG SetProForTestingIntent so
        // AppIntentsTesting can exercise the Pro path in the out-of-process app it
        // launches (that framework has no launch-argument hook). nil = fall through
        // to real StoreKit. #if DEBUG, so it never exists in a shipping build.
        if let override = proTestingOverride { return override }
        #endif
        // Pro on the coach's account (web, or another Apple ID), from the last
        // answer cached on the device; refreshAccountPro keeps it current.
        let appStorePro = await appStoreGrantsPro()
        let accountPro = AccountPro.cachedGrantsPro()
        Log.purchase.info("Pro: App Store \(appStorePro, privacy: .public), account \(accountPro, privacy: .public)")
        return appStorePro || accountPro
    }

    /// Pro from this device's App Store purchases alone, whatever the account says.
    nonisolated static func appStoreGrantsPro() async -> Bool {
        // Any active/owned entitlement for the legacy purchase OR the
        // subscription grants Pro. currentEntitlements already excludes expired
        // subscriptions and refunded purchases, so presence here is sufficient.
        var seen = 0
        var unverified = 0
        var granting = false

        for await result in Transaction.currentEntitlements {
            seen += 1
            guard case .verified(let tx) = result else {
                unverified += 1
                continue
            }
            // Product IDs are our own constants, not account data — public so
            // they're readable in Console when diagnosing a "why am I not Pro".
            Log.purchase.debug("Entitlement: \(tx.productID, privacy: .public)")
            if productGrantsPro(tx.productID) { granting = true }
        }

        // The whole diagnostic in one line. `seen: 0` means StoreKit returned an
        // empty entitlement set — which is what a local .storekit test config,
        // a sandbox account with no purchase, or a first launch before sync all
        // look like. It is NOT the same as owning a product we didn't match,
        // which would show seen > 0 with granting false.
        Log.purchase.info(
            "Entitlement check: seen \(seen, privacy: .public), unverified \(unverified, privacy: .public), pro \(granting, privacy: .public)"
        )
        return granting
    }

    /// Whether Pro is a subscription that goes on charging, from the App Store
    /// or the web: what Delete Account warns about. The one-time unlock and Pro
    /// granted for good have nothing to cancel.
    nonisolated static func hasSubscriptionNow() async -> Bool {
        if AccountPro.cachedIsSubscription() { return true }
        return await hasAppStoreSubscriptionNow()
    }

    /// A subscription on this Apple Account, which Apple's own sheet manages.
    nonisolated static func hasAppStoreSubscriptionNow() async -> Bool {
        for await result in Transaction.currentEntitlements {
            if case .verified(let tx) = result, tx.productID == subscriptionProductID { return true }
        }
        return false
    }

    #if DEBUG
    /// Test-only Pro override, set by the DEBUG `SetProForTestingIntent` and
    /// cleared by `ResetTestDataIntent`. nil = use real StoreKit entitlements. Lets
    /// AppIntentsTesting drive the Pro path in the out-of-process app, which exposes
    /// no launch-argument hook. Never compiled into a shipping build.
    nonisolated private static let proTestingOverrideKey = "stl.debug.forcePro"
    nonisolated static var proTestingOverride: Bool? {
        UserDefaults.standard.object(forKey: proTestingOverrideKey) as? Bool
    }
    nonisolated static func setProTestingOverride(_ value: Bool?) {
        if let value {
            UserDefaults.standard.set(value, forKey: proTestingOverrideKey)
        } else {
            UserDefaults.standard.removeObject(forKey: proTestingOverrideKey)
        }
    }
    #endif

    /// Resolves `status` out of `.undetermined` for good. Called on launch and
    /// again on every `Transaction.updates` event, so a lapse or refund moves
    /// this back to `.free` rather than leaving stale Pro behind.
    ///
    /// "Pro" can be settled by StoreKit alone; "free" waits until the account
    /// has answered too (`accountResolved`), or a coach who paid on the web
    /// would be shown a paywall while the network catches up.
    func checkEntitlement() async {
        if await Self.isProNow() {
            status = .pro
        } else if accountResolved {
            status = .free
        }
    }

    /// Set once the account's Pro is known for this launch (signed out counts).
    private var accountResolved = false

    /// Re-reads Pro on the signed-in coach's account (nil = signed out), then
    /// re-derives `status`. Run when the session loads or changes, and when the
    /// app comes back to the foreground. Offline, the cached answer stands; a
    /// slow network is given a few seconds before the cache is used anyway.
    func refreshAccountPro(userID: UUID?) async {
        let id = userID?.uuidString.lowercased()
        AccountPro.forget(unlessBelongingTo: id)
        if let id, let fresh = await Self.withTimeout(seconds: 5, { await AccountPro.fetch(userID: id) }) {
            AccountPro.save(fresh)
        }
        accountResolved = true
        await checkEntitlement()
        if let userID { await pullProOntoAccount(userID: userID) }
    }

    /// Accounts the server has already looked up this launch, so a purchase it
    /// doesn't accept (a TestFlight one, in production) isn't asked about again
    /// every time the app comes to the front.
    private var pulledAccounts: Set<UUID> = []

    /// Puts Pro this device has from the App Store onto the signed-in coach's
    /// account when it isn't there yet. Without it, someone who paid before 4.0
    /// and signs in has Pro here but not on the web, and the server refuses
    /// their invites: RevenueCat merges the purchase at sign-in but doesn't
    /// tell the server.
    ///
    /// The steps are parameters so tests can run it without StoreKit or a server.
    func pullProOntoAccount(
        userID: UUID,
        appStorePro: () async -> Bool = { await PurchaseManager.appStoreGrantsPro() },
        ready: (UUID) async -> Bool = { await RevenueCatSync.isReady(for: $0) },
        askServer: () async -> Bool = { await AccountPro.requestServerRefresh() },
        fetch: (String) async -> AccountPro.Snapshot? = { await AccountPro.fetch(userID: $0) }
    ) async {
        let id = userID.uuidString.lowercased()
        // The account's answer must be in, and be "not Pro".
        guard !pulledAccounts.contains(userID),
              let known = AccountPro.cached(), known.userID == id, !known.grantsPro(at: .now),
              await appStorePro(), await ready(userID) else { return }
        // Marked before asking, so an overlapping call doesn't ask twice.
        guard pulledAccounts.insert(userID).inserted else { return }
        guard await askServer(), let fresh = await fetch(id) else {
            pulledAccounts.remove(userID)  // offline: try again next time
            return
        }
        // Signed out, or someone else signed in, while we waited.
        guard AccountPro.cached()?.userID == id else { return }
        AccountPro.save(fresh)
        await checkEntitlement()
    }

    /// The operation's answer, or nil if it takes longer than `seconds`.
    nonisolated private static func withTimeout<T: Sendable>(
        seconds: Double, _ operation: @escaping @Sendable () async -> T?
    ) async -> T? {
        await withTaskGroup(of: T?.self) { group in
            group.addTask { await operation() }
            group.addTask {
                try? await Task.sleep(for: .seconds(seconds))
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    // MARK: - Display Copy
    // One source of truth for price/CTA/legal strings so the main paywall and
    // the two inline locked-feature prompts never drift apart or hardcode a
    // stale price. All derive from the loaded product when available.

    /// Localized "price/period" for the subscription, e.g. "$9.99/year".
    /// Falls back to a period-less price if the subscription unit is unknown,
    /// and to a plain placeholder if the product hasn't loaded yet.
    var priceText: String {
        guard let product = subscriptionProduct else { return "$9.99/year" }
        guard let period = product.subscription?.subscriptionPeriod else {
            return product.displayPrice
        }
        return "\(product.displayPrice)/\(period.unitLabel)"
    }

    /// Primary button label. Promises the free trial only when the account is
    /// actually eligible for it.
    var ctaLabel: String {
        isEligibleForIntroOffer ? "Start 7-day free trial" : "Subscribe — \(priceText)"
    }

    /// Plan-summary headline shown above the button.
    var planHeadline: String {
        isEligibleForIntroOffer ? "7 days free, then \(priceText)" : priceText
    }

    /// Auto-renew disclosure required by App Review 3.1.2. Terms/Privacy links
    /// are appended by the view so they remain tappable.
    var legalText: String {
        if isEligibleForIntroOffer {
            return "After the 7-day free trial, \(priceText) is charged to your Apple Account. Renews automatically unless canceled at least 24 hours before the period ends. Manage in Settings."
        }
        return "\(priceText) is charged to your Apple Account. Renews automatically unless canceled at least 24 hours before the period ends. Manage in Settings."
    }

    // MARK: - Load Product (fetches live price + trial eligibility from StoreKit)

    func loadProduct() async {
        isLoading = true
        do {
            let products = try await Product.products(for: [Self.subscriptionProductID])
            subscriptionProduct = products.first
            await refreshIntroEligibility()
        } catch {
            purchaseError = "Couldn't load the price. Try again."
        }
        isLoading = false
    }

    /// A coach is eligible for the intro offer only if the subscription defines
    /// one and StoreKit confirms this Apple Account hasn't used it before.
    private func refreshIntroEligibility() async {
        guard
            let sub = subscriptionProduct?.subscription,
            sub.introductoryOffer != nil
        else {
            isEligibleForIntroOffer = false
            return
        }
        isEligibleForIntroOffer = await sub.isEligibleForIntroOffer
    }

    // MARK: - Purchase

    func purchase() async {
        guard let product = subscriptionProduct else {
            purchaseError = "The upgrade isn't available right now. Try again in a bit."
            return
        }

        isLoading = true
        purchaseError = nil

        do {
            // Signed in: tag the purchase with the account, so Apple's records
            // (and RevenueCat's) tie it to this coach and not just the device.
            var options: Set<Product.PurchaseOption> = []
            if let userID = AccountManager.shared.user?.id {
                options.insert(.appAccountToken(userID))
            }
            let result = try await product.purchase(options: options)
            // Before finishing the transaction below, as RevenueCat requires.
            await RevenueCatSync.record(result)
            switch result {
            case .success(let verification):
                if case .verified(let tx) = verification {
                    await tx.finish()
                    #if DEBUG
                    // A test purchase must not undo Force Free, or a free-tier
                    // check can quietly turn into a Pro one mid-session.
                    status = Self.proTestingOverride == false ? .free : .pro
                    #else
                    status = .pro
                    #endif
                    Analytics.signal("paywall.converted", parameters: ["source": lastPaywallSource])
                } else {
                    purchaseError = "Couldn't verify that purchase. Try Restore Purchase, and contact support if it still doesn't unlock."
                }
            case .userCancelled:
                break  // user dismissed — no error shown
            case .pending:
                purchaseError = "Purchase is pending approval (Ask to Buy). Check back soon."
            @unknown default:
                break
            }
        } catch {
            purchaseError = "Purchase failed: \(error.localizedDescription)"
        }

        isLoading = false
    }

    // MARK: - Link to the account

    /// This Apple ID has Pro but the signed-in account doesn't (a second
    /// account, or the first-launch sync never got through). Sends the purchase
    /// to RevenueCat again, then waits for the account to show it. False when
    /// it hasn't arrived after about 20 seconds.
    func linkPurchaseToAccount(userID: UUID) async -> Bool {
        _ = await RevenueCatSync.isReady(for: userID)
        await RevenueCatSync.syncPurchases()
        let id = userID.uuidString.lowercased()
        for attempt in 0..<10 {
            if attempt > 0 { try? await Task.sleep(for: .seconds(2)) }
            // RevenueCat doesn't always send the server a webhook, so ask.
            if attempt % 3 == 0 { _ = await AccountPro.requestServerRefresh() }
            if let fresh = await AccountPro.fetch(userID: id) {
                AccountPro.save(fresh)
                if fresh.grantsPro(at: .now) {
                    await checkEntitlement()
                    return true
                }
            }
        }
        return false
    }

    // MARK: - Restore

    func restore() async {
        isLoading = true
        purchaseError = nil

        do {
            try await AppStore.sync()
            await RevenueCatSync.syncPurchases()
            await checkEntitlement()
            if isPro {
                Analytics.signal("pro.restored")
                // Signed in: put what was just restored on the account too.
                if let id = AccountPro.cached()?.userID, let userID = UUID(uuidString: id) {
                    pulledAccounts.remove(userID)
                    await pullProOntoAccount(userID: userID)
                }
            } else {
                purchaseError = "No previous purchase found for this Apple ID."
            }
        } catch {
            purchaseError = "Restore failed: \(error.localizedDescription)"
        }

        isLoading = false
    }

}

// MARK: - Subscription Period Formatting

private extension Product.SubscriptionPeriod {
    /// Singular period word for a "price/period" string, e.g. "year", "month".
    /// StoreKit periods are usually value 1 (1 year); if a product ever uses a
    /// multi-unit period (e.g. every 6 months) we fall back to a plural form.
    var unitLabel: String {
        let base: String
        switch unit {
        case .day:   base = "day"
        case .week:  base = "week"
        case .month: base = "month"
        case .year:  base = "year"
        @unknown default: base = "period"
        }
        return value == 1 ? base : "\(value) \(base)s"
    }
}
