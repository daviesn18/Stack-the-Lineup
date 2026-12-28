//
//  ConfirmLink.swift
//  Lineup Builder
//
//  The link in the "Confirm your email" message opens the app and signs the
//  coach in, instead of leaving them signed in on the web only.
//
//  app.stackthelineup.com/auth/confirm?token_hash=…&type=email is a universal
//  link once the web app's apple-app-site-association lists it. Without the
//  app, or on a computer, the web page of the same address does the job.
//  Password resets, invites and email changes stay on the web: that's where
//  the Choose a password page is.
//

import Foundation
import Supabase
import UIKit
import os

nonisolated enum ConfirmLink {
    /// The one-time token in a sign-up confirmation link, or nil for any other
    /// URL. The custom scheme is for simulator testing, as with InviteLink.
    static func tokenHash(from url: URL) -> String? {
        let path = url.pathComponents.filter { $0 != "/" }.map { $0.lowercased() }
        switch url.scheme?.lowercased() {
        case "https":
            guard url.host?.lowercased() == InviteLink.host, path == ["auth", "confirm"] else { return nil }
        case "stackthelineup":
            guard url.host?.lowercased() == "auth", path == ["confirm"] else { return nil }
        default:
            return nil
        }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard query.first(where: { $0.name == "type" })?.value == "email",
              let token = query.first(where: { $0.name == "token_hash" })?.value?.trimmingCharacters(in: .whitespaces),
              !token.isEmpty else { return nil }
        return token
    }
}

/// Keeps a session in memory only, so confirming a second account can't touch
/// the one that's signed in until it has worked.
private nonisolated final class MemoryAuthStorage: AuthLocalStorage, @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: Data] = [:]
    func store(key: String, value: Data) throws { lock.withLock { values[key] = value } }
    func retrieve(key: String) throws -> Data? { lock.withLock { values[key] } }
    func remove(key: String) throws { lock.withLock { values[key] = nil } }
}

extension AccountManager {

    /// Finishes a confirmation link: confirms the email and signs in here. A
    /// coach already signed in to another account is asked first.
    ///
    /// The messages are UIKit alerts because the link usually arrives while
    /// Settings or the join sheet is open, and an alert on ContentView doesn't
    /// show from underneath a sheet.
    func openConfirmLink(tokenHash: String, store: LineupStore) async {
        // The same link can arrive as a URL and as a browsing activity.
        guard confirmingToken != tokenHash else { return }
        confirmingToken = tokenHash
        defer { confirmingToken = nil }

        // A link that launches the app gets here before the stored session does.
        for _ in 0..<100 where !isLoaded { try? await Task.sleep(for: .milliseconds(50)) }

        do {
            if isSignedIn {
                guard try await switchAccount(tokenHash: tokenHash, store: store) else { return }
            } else {
                _ = try await supabase.auth.verifyOTP(tokenHash: tokenHash, type: .email)
            }
            Analytics.signal("account.emailConfirmed")
            // Let the sign-in screen close first. A pending invite opens its own sheet.
            try? await Task.sleep(for: .seconds(1))
            guard store.pendingInviteToken == nil else { return }
            await Self.alert("You're Signed In", "Your email is confirmed. Your account works here and at app.stackthelineup.com.")
        } catch is URLError {
            await Self.alert("Couldn't Confirm Your Email", "You're offline. Connect, then open the link again.")
        } catch {
            Log.sync.error("Confirm link failed: \(error.localizedDescription, privacy: .public)")
            await Self.alert("This Link Doesn't Work Anymore",
                             isSignedIn ? "It may have been used already. You're still signed in."
                             : "It may have been used already, or expired. If you've confirmed your email, sign in with your password.")
        }
    }

    /// Asks, then confirms the new account apart from the current session, and
    /// only then swaps them. False when nothing changed.
    private func switchAccount(tokenHash: String, store: LineupStore) async throws -> Bool {
        let current = email ?? "another account"
        guard await store.accountPendingCount() == 0 else {
            await Self.alert("Some Changes Haven't Synced",
                             "You're signed in as \(current), with changes that aren't in that account yet. Connect and let them sync, then open the link again.")
            return false
        }
        guard await Self.ask("Switch Accounts?",
                             "You're signed in as \(current). Its teams leave this device and stay in that account.",
                             action: "Switch") else { return false }

        let separate = SupabaseClient(
            supabaseURL: SupabaseConfig.url, supabaseKey: SupabaseConfig.publishableKey,
            options: SupabaseClientOptions(auth: .init(storage: MemoryAuthStorage(), autoRefreshToken: false)))
        guard let session = try await separate.auth.verifyOTP(tokenHash: tokenHash, type: .email).session else {
            throw AccountError.message("No session")
        }
        if session.user.id != user?.id {
            await signOut()
            await store.removeAccountFromDevice()
        }
        try await supabase.auth.setSession(accessToken: session.accessToken, refreshToken: session.refreshToken)
        return true
    }

    // MARK: - Alerts over whatever is on screen

    private static func alert(_ title: String, _ message: String) async {
        _ = await present(title, message, action: "OK", cancel: false)
    }

    private static func ask(_ title: String, _ message: String, action: String) async -> Bool {
        await present(title, message, action: action, cancel: true)
    }

    private static func present(_ title: String, _ message: String, action: String, cancel: Bool) async -> Bool {
        // On a cold launch the window can still be on its way.
        for _ in 0..<40 where topViewController()?.viewIfLoaded?.window == nil {
            try? await Task.sleep(for: .milliseconds(50))
        }
        guard let presenter = topViewController() else { return false }
        return await withCheckedContinuation { continuation in
            let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
            if cancel { alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in continuation.resume(returning: false) }) }
            alert.addAction(UIAlertAction(title: action, style: .default) { _ in continuation.resume(returning: true) })
            presenter.present(alert, animated: true)
        }
    }
}
