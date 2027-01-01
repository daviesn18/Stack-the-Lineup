//
//  AccountViews.swift
//  Lineup Builder
//
//  Settings › Account and the sign-in screen (Merge 0). Signing in is optional:
//  signed out, the app works exactly as before.
//

import AuthenticationServices
import StoreKit
import SwiftUI

// MARK: - Settings › Account

/// You, on every device: who's signed in, Pro, signing out, and deleting the
/// account, which sits apart at the bottom.
struct AccountPage: View {
    @EnvironmentObject private var purchaseManager: PurchaseManager
    @EnvironmentObject private var account: AccountManager
    @EnvironmentObject private var store: LineupStore
    @State private var confirmingSignOut = false
    /// Account teams with changes not yet in the account, counted when the
    /// coach taps Sign Out (Merge 0b).
    @State private var unsyncedCount = 0
    @State private var confirmingDelete = false
    /// Pro that goes on charging after the account is gone, checked when the
    /// coach taps Delete Account.
    @State private var hasSubscription = false
    @State private var deleting = false
    @State private var deleteError: String?
    @State private var showingPaywall = false
    /// A subscription the coach can manage, and whether Apple bills it.
    @State private var canManage = false
    @State private var appStoreBills = false
    @State private var showingManage = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        List {
            if account.isSignedIn {
                Section {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(AccountLabel.title(email: account.email, name: account.name))
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Text(AccountLabel.subtitle(methods: account.methods, email: account.email))
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .combine)

                if let status = store.accountSyncStatus, !store.accountTeamIDs.isEmpty {
                        Label(AccountSyncText.line(status), systemImage: Self.symbol(for: status))
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                }
                }
            } else if account.isLoaded {
                Section {
                    NavigationLink(value: SettingsRoute.signIn) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Sign In")
                                Text("Optional. One account for iPhone, iPad and the web.")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "person.crop.circle")
                        }
                    }
                } footer: {
                    Text(store.accountTeamIDs.isEmpty
                         ? "Your teams stay on this device whether or not you sign in."
                         : "You've been signed out. Sign back in to sync your account's teams.")
                }
            }

            proSection

            if account.isSignedIn {
                Section {
                    Button("Sign Out") {
                        Task {
                            unsyncedCount = await store.accountPendingCount()
                            confirmingSignOut = true
                        }
                    }
                        .confirmationDialog(unsyncedCount > 0 ? "Some changes haven't synced" : "Sign out on this device?",
                                            isPresented: $confirmingSignOut, titleVisibility: .visible) {
                            if unsyncedCount > 0 {
                                Button("Sync Now") { store.syncAccount() }
                            }
                            Button(unsyncedCount > 0 ? "Sign Out Anyway" : "Sign Out", role: .destructive) {
                                Task {
                                    await account.signOut()
                                    await store.removeAccountFromDevice()
                                }
                            }
                        } message: {
                            if unsyncedCount > 0 {
                                Text(unsyncedCount == 1
                                     ? "1 team has changes that aren't in your account yet. Signing out removes your account's teams from this device, and those changes with them."
                                     : "\(unsyncedCount) teams have changes that aren't in your account yet. Signing out removes your account's teams from this device, and those changes with them.")
                            } else if !store.accountTeamIDs.isEmpty {
                                Text("Your account's teams leave this device and stay in your account. Sign back in anytime to get them back.")
                            } else {
                                Text("You can sign back in anytime.")
                            }
                        }
                }

                Section {
                    Button(role: .destructive) {
                        Task {
                            hasSubscription = await PurchaseManager.hasSubscriptionNow()
                            confirmingDelete = true
                        }
                    } label: {
                        HStack {
                            Text("Delete Account")
                            if deleting { Spacer(); ProgressView() }
                        }
                    }
                    .disabled(deleting)
                    .alert("Delete your account?", isPresented: $confirmingDelete) {
                        Button("Delete Account", role: .destructive) { delete() }
                        Button("Cancel", role: .cancel) {}
                    } message: {
                        Text(DeleteAccountText.message(usesApple: account.methods.contains(.apple), hasSubscription: hasSubscription))
                    }
                    .alert("Couldn't delete the account", isPresented: Binding(get: { deleteError != nil }, set: { if !$0 { deleteError = nil } })) {
                        Button("OK", role: .cancel) {}
                    } message: {
                        Text(deleteError ?? "")
                    }
                } footer: {
                    Text("Erases your sign-in and everything saved to it, on every device.")
                }
            }
        }
        .navigationTitle("Account")
        .navigationBarTitleDisplayMode(.inline)
        .manageSubscriptionsSheet(isPresented: $showingManage)
        .fullScreenCover(isPresented: $showingPaywall) {
            ProGate(source: "settings", navTitle: "Stack the Lineup Pro")
                .environmentObject(purchaseManager)
        }
        .task(id: purchaseManager.isPro) {
            appStoreBills = await PurchaseManager.hasAppStoreSubscriptionNow()
            canManage = await PurchaseManager.hasSubscriptionNow()
        }
    }

    private var proSection: some View {
        Section("Pro") {
            if purchaseManager.isPro {
                LabeledContent {
                    Text("Active")
                } label: {
                    Label("Stack the Lineup Pro", systemImage: "star.circle.fill")
                }
                if canManage {
                    Button("Manage Subscription") {
                        // Bought on the web: the web's Account page manages it.
                        if appStoreBills { showingManage = true }
                        else if let url = URL(string: "https://app.stackthelineup.com") { openURL(url) }
                    }
                }
            } else if purchaseManager.showsLockedUI {
                // Not `else`: while the entitlement is undetermined a paying
                // coach would be shown an upgrade pitch.
                UpgradeRow { showingPaywall = true }
            }

            Button {
                Task { await purchaseManager.restore() }
            } label: {
                if purchaseManager.isLoading { ProgressView() } else { Text("Restore Purchase") }
            }
            .disabled(purchaseManager.isLoading)

            if let error = purchaseManager.purchaseError {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
            }
        }
    }

    private static func symbol(for status: AccountSyncStatus) -> String {
        switch status.state {
        case .upToDate: return "checkmark.icloud"
        case .pending: return "arrow.triangle.2.circlepath.icloud"
        case .offline: return "icloud.slash"
        case .signInNeeded, .failed: return "exclamationmark.icloud"
        }
    }

    private func delete() {
        deleting = true
        Task {
            do {
                try await account.deleteAccount()
                await store.removeAccountFromDevice()
            } catch {
                // Backing out of Apple's sheet is a cancel, not a failure.
                if let message = AccountError.coachMessage(for: error) { deleteError = message }
            }
            deleting = false
        }
    }
}

/// The way to Pro, on the Account page and at the top of Settings.
struct UpgradeRow: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Upgrade to Pro")
                        .foregroundStyle(Color.primary)
                    Text("Coaches Guide PDF, Game History & AI Insights")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
            } icon: {
                Image(systemName: "star.circle.fill")
            }
        }
    }
}

// MARK: - Delete Account wording

nonisolated enum DeleteAccountText {
    static func message(usesApple: Bool, hasSubscription: Bool) -> String {
        var parts = ["This erases your sign-in and everything saved to it online, on every device."]
        if usesApple { parts.append("Apple will ask you to confirm.") }
        parts.append("This can't be undone.")
        let text = parts.joined(separator: " ")
        guard hasSubscription else { return text }
        return text + "\n\nIt doesn't cancel your Pro subscription. Cancel it first, where you subscribed, or you'll keep being charged."
    }
}

// MARK: - Teams from the last account

/// Shown while signing in, when a lapsed session left an account's teams on
/// this device: a different account doesn't take them over.
nonisolated enum LeftoverTeamsText {
    static func message(teamNames: [String]) -> String? {
        guard let first = teamNames.first else { return nil }
        return teamNames.count == 1
            ? "\(first) is in the account you used here before. Sign in to that account to keep using it. If you use a different one, \(first) leaves this device."
            : "\(teamNames.count) teams are in the account you used here before. Sign in to that account to keep using them. If you use a different one, they leave this device."
    }
}

// MARK: - Apple and Google

/// The two provider buttons, on the sign-in screen and in first-time setup.
struct SignInProviderButtons: View {
    @EnvironmentObject private var account: AccountManager
    @Environment(\.colorScheme) private var colorScheme
    @Binding var busy: Bool
    @Binding var error: String?
    var onStart: () -> Void = {}
    @State private var appleNonce = ""

    var body: some View {
        VStack(spacing: 12) {
            SignInWithAppleButton(.continue) { request in
                appleNonce = SignInNonce.random()
                request.requestedScopes = [.fullName, .email]
                request.nonce = SignInNonce.sha256(appleNonce)
            } onCompletion: { result in
                switch result {
                case .success(let authorization):
                    run { try await account.signInWithApple(authorization, rawNonce: appleNonce) }
                case .failure(let failure):
                    if (failure as? ASAuthorizationError)?.code != .canceled {
                        error = AuthErrorWording.message(for: failure.localizedDescription)
                    }
                }
            }
            .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
            .frame(height: 48)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .disabled(busy)

            Button {
                run { try await account.signInWithGoogle() }
            } label: {
                HStack(spacing: 8) {
                    Image("GoogleG")
                        .resizable()
                        .frame(width: 18, height: 18)
                    Text("Continue with Google")
                        .font(.system(size: 17, weight: .medium))
                }
                .frame(maxWidth: .infinity, minHeight: 48)
                .foregroundStyle(Color(red: 0.12, green: 0.12, blue: 0.12))
                .background(Color.white, in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color(red: 0.45, green: 0.47, blue: 0.46), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(busy)
        }
    }

    private func run(_ step: @escaping () async throws -> Void) {
        busy = true
        error = nil
        onStart()
        Task {
            do {
                try await step()
            } catch {
                self.error = AccountError.coachMessage(for: error)
            }
            busy = false
        }
    }
}

// MARK: - Sign-in sheet

struct SignInView: View {
    @EnvironmentObject private var account: AccountManager
    @Environment(\.dismiss) private var dismiss

    private enum Mode { case signIn, create, reset }
    @State private var mode: Mode

    /// A team invite waiting on this account (Merge 4): the screen opens on
    /// Create Account when `startCreating`, and an email sign-up carries the
    /// invite so the coach joins after confirming.
    private let invite: String?
    /// First-time setup shows Apple and Google on the screen before this one.
    private let emailOnly: Bool

    init(startCreating: Bool = false, invite: String? = nil, emailOnly: Bool = false) {
        self.emailOnly = emailOnly
        _mode = State(initialValue: startCreating ? .create : .signIn)
        self.invite = invite
    }
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    @State private var leftoverTeams: String?
    @StateObject private var botCheck = BotCheck()
    @FocusState private var focused: Field?
    private enum Field { case email, password }

    var body: some View {
        ScrollView {
                VStack(spacing: 20) {
                    Text(mode == .reset
                         ? "Enter your email and we'll send a link to choose a new password."
                         : invite != nil && mode == .create
                         ? "Make a free account to join the team. Your teams on this iPhone stay as they are."
                         : "Use the same account on iPhone, iPad and app.stackthelineup.com.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)

                    if mode != .reset, let leftoverTeams {
                        Label(leftoverTeams, systemImage: "info.circle")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    if mode != .reset && !emailOnly {
                        SignInProviderButtons(busy: $busy, error: $error, onStart: { notice = nil })
                        orDivider
                    }
                    emailForm

                    if let error {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let notice {
                        Label(notice, systemImage: "envelope.badge")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(20)
                .frame(maxWidth: 440)
                .frame(maxWidth: .infinity)
            }
        .navigationTitle(mode == .create ? "Create Account" : mode == .reset ? "Reset Password" : "Sign In")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            guard !account.isSignedIn, case .loaded(let teams)? = AccountTeamStore.current()?.loadTeams() else { return }
            leftoverTeams = LeftoverTeamsText.message(teamNames: teams.map(\.name))
        }
        // Signed in: back to Settings, which now shows the account.
        .onChange(of: account.isSignedIn) { _, signedIn in
            if signedIn { dismiss() }
        }
    }

    private var orDivider: some View {
        HStack {
            Rectangle().frame(height: 0.5).foregroundStyle(.quaternary)
            Text("or").font(.footnote).foregroundStyle(.secondary)
            Rectangle().frame(height: 0.5).foregroundStyle(.quaternary)
        }
    }

    // MARK: Email

    private var emailForm: some View {
        VStack(spacing: 12) {
            TextField("Email", text: $email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focused, equals: .email)
                .submitLabel(mode == .reset ? .send : .next)
                .onSubmit { if mode == .reset { submit() } else { focused = .password } }
                .padding(12)
                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))

            if mode != .reset {
                SecureField(mode == .create ? "Password (at least 8 characters)" : "Password", text: $password)
                    .textContentType(mode == .create ? .newPassword : .password)
                    .focused($focused, equals: .password)
                    .submitLabel(.go)
                    .onSubmit(submit)
                    .padding(12)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
            }

            BotCheckView(check: botCheck)

            Button(action: submit) {
                Group {
                    if busy { ProgressView().tint(.white) }
                    else { Text(mode == .create ? "Create Account" : mode == .reset ? "Send Reset Link" : "Sign In") }
                }
                .font(.headline)
                .frame(maxWidth: .infinity, minHeight: 48)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.roundedRectangle(radius: 10))
            .disabled(busy || !canSubmit)

            HStack {
                if mode == .signIn {
                    Button("Forgot password?") { switchTo(.reset) }
                    Spacer()
                    Button("Create account") { switchTo(.create) }
                } else {
                    Button(emailOnly && mode == .create ? "Have an account? Sign in" : "Back to sign in") { switchTo(.signIn) }
                    Spacer()
                }
            }
            .font(.footnote)
        }
    }

    private var trimmedEmail: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var canSubmit: Bool {
        guard trimmedEmail.contains("@") else { return false }
        return mode == .reset || (mode == .create ? password.count >= 8 : !password.isEmpty)
    }

    private func switchTo(_ next: Mode) {
        mode = next
        error = nil
        notice = nil
    }

    private func submit() {
        guard canSubmit, !busy else { return }
        let email = trimmedEmail
        let password = password
        switch mode {
        case .signIn:
            run { try await account.signIn(email: email, password: password, botCheck: botCheck.token()) }
        case .create:
            run {
                let outcome = try await account.signUp(email: email, password: password, invite: invite, botCheck: botCheck.token())
                if outcome == .signedIn { return }
                if outcome == .alreadyRegistered {
                    // They typed the account's password: just sign them in.
                    do {
                        try await signInAfterSignUp(email: email, password: password)
                        return
                    } catch let error where error.localizedDescription.lowercased().contains("invalid login credentials") {}
                }
                notice = SignUpOutcome.checkEmailNotice(joiningTeam: invite != nil)
                mode = .signIn
            }
        case .reset:
            run {
                try await account.sendPasswordReset(email: email, botCheck: botCheck.token())
                notice = "If \(email) has an account, a reset link is on its way. It opens in your browser."
                mode = .signIn
            }
        }
    }

    /// The sign-up just used up a bot check, and each one may show a box to
    /// tick. So try without, and run a second only if the server asks for it.
    private func signInAfterSignUp(email: String, password: String) async throws {
        do {
            try await account.signIn(email: email, password: password, botCheck: nil)
        } catch let error where AuthErrorWording.needsBotCheck(error.localizedDescription) {
            try await account.signIn(email: email, password: password, botCheck: botCheck.token())
        }
    }

    /// Runs one sign-in step with the spinner on and the error shown in coach terms.
    private func run(_ step: @escaping () async throws -> Void) {
        busy = true
        error = nil
        notice = nil
        Task {
            do {
                try await step()
            } catch {
                self.error = AccountError.coachMessage(for: error)
            }
            busy = false
        }
    }
}

#Preview("Sign in") {
    NavigationStack {
        SignInView()
    }
    .environmentObject(AccountManager.shared)
}
