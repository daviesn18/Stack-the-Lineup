//
//  JoinTeamSheet.swift
//  Lineup Builder
//
//  Merge 4: opening an invite link (app.stackthelineup.com/join/<token>).
//
//  Joining needs an account, so a signed-out coach makes one (or signs in)
//  first, right from the sheet. The invite is kept (PendingInvite) until they
//  join, so leaving to confirm an email or closing the app doesn't lose it:
//  the moment they're signed in, they join and the team opens, without
//  opening the link again. A coach who was already signed in sees who invited
//  them to which team and what they'll be able to do, and taps Join.
//

import Auth
import SwiftUI

struct JoinTeamSheet: View {
    let token: String
    /// Join without asking: the coach opened this link before they had an
    /// account, and has just signed in (see ContentView).
    var autoJoin = false

    @EnvironmentObject var store: LineupStore
    @EnvironmentObject var account: AccountManager
    @Environment(\.dismiss) private var dismiss

    private enum Phase: Equatable {
        case signedOut
        case loading
        case ready(AccountSharing.InvitePreview)
        case joining(AccountSharing.InvitePreview)
        case invalid
        case failed(String)
        /// Joined, but the team hasn't arrived on this device yet (offline).
        case joinedPending(String)
    }
    @State private var phase: Phase = .loading
    /// The coach was signed out when this sheet opened, so signing in here
    /// joins straight away.
    @State private var signedInHere = false
    /// The invite waiting on "What should we call you?".
    @State private var askingName: AccountSharing.InvitePreview?
    @State private var enteredName = ""

    var body: some View {
        NavigationStack {
            content
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .navigationTitle("Join a Team")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") {
                            // Declined: don't join later behind their back.
                            Task { await PendingInvite.finished() }
                            dismiss()
                        }
                    }
                }
        }
        .alert("What should we call you?",
               isPresented: Binding(get: { askingName != nil }, set: { if !$0 { askingName = nil } }),
               presenting: askingName) { p in
            TextField("Your name", text: $enteredName)
                .textInputAutocapitalization(.words)
            Button("Join Team") { join(p, name: AccountSharing.nameToSave(enteredName, current: nil) ?? "") }
            // Back to the invite, where they can still join.
            Button("Cancel", role: .cancel) {}
        } message: { p in
            Text("The other coaches on \(p.teamName) see this name. You can change it later in the team's settings.")
        }
        .task(id: "\(account.isLoaded)-\(account.user?.id.uuidString ?? "")") { await load() }
    }

    @ViewBuilder
    private var content: some View {
        switch phase {
        case .signedOut:
            VStack(spacing: 16) {
                header(systemImage: "person.2.badge.key", title: "Make a free account to join",
                       detail: "A head coach invited you to their team. It takes a minute, and you'll join as soon as you're in. Your teams on this iPhone stay as they are.")
                NavigationLink {
                    SignInView(startCreating: true, invite: token)
                } label: {
                    Text("Create Free Account").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                NavigationLink {
                    SignInView(invite: token)
                } label: {
                    Text("I Already Have an Account").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
            }
        case .loading:
            ProgressView("Checking the invite…")
        case .ready(let p), .joining(let p):
            VStack(spacing: 16) {
                header(systemImage: "person.2.fill",
                       title: p.isMember ? "You're already on \(p.teamName)" : "\(p.ownerName.isEmpty ? "A head coach" : p.ownerName) invited you to coach \(p.teamName)",
                       detail: p.isMember ? "Open it to pick up where you left off."
                                          : (p.role == .viewer ? TeamSharePermission.readOnly : .readWrite).participantExplanation)
                Button {
                    join(p)
                } label: {
                    Group {
                        if case .joining = phase { ProgressView() } else { Text(p.isMember ? "Open Team" : "Join Team") }
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(phase == .joining(p))
            }
        case .invalid:
            header(systemImage: "link.badge.plus", title: "This invite link doesn't work",
                   detail: "It may have been replaced or the team stopped sharing. Ask the head coach to send a new link.")
        case .failed(let message):
            VStack(spacing: 16) {
                header(systemImage: "exclamationmark.triangle", title: "Couldn't open the invite", detail: message)
                Button("Try Again") { Task { await load() } }
            }
        case .joinedPending(let name):
            header(systemImage: "checkmark.circle", title: "You joined \(name)",
                   detail: "It'll appear on this device the next time you're online.")
        }
    }

    private func header(systemImage: String, title: String, detail: String) -> some View {
        VStack(spacing: 10) {
            Image(systemName: systemImage)
                .font(.system(size: 40))
                .foregroundColor(.accentColor)
            Text(title)
                .font(.title3.bold())
                .multilineTextAlignment(.center)
            Text(detail)
                .font(.subheadline)
                .foregroundColor(.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// The name to join with: the one on this coach's own teams, else the one
    /// from their sign-in. Joined teams carry the head coach's name, so they're
    /// skipped, and so are device names. Only a suggestion: joining always asks.
    private var myCoachName: String? {
        let own = store.teams
            .filter { store.access(for: $0.id)?.isOwner ?? true }
            .map(\.coachName)
        let metadata = account.user?.userMetadata ?? [:]
        let signIn = ["display_name", "full_name", "name"].compactMap { metadata[$0]?.stringValue }
        return AccountSharing.joinName(from: own + signIn, deviceName: UIDevice.current.name)
    }

    private func load() async {
        guard account.isLoaded else {
            phase = .loading
            return
        }
        guard account.isSignedIn else {
            signedInHere = true
            PendingInvite.save(token)
            phase = .signedOut
            return
        }
        phase = .loading
        do {
            if let p = try await AccountSharing.preview(token: token) {
                if autoJoin || signedInHere {
                    join(p)
                } else {
                    phase = .ready(p)
                }
            } else {
                await PendingInvite.finished()
                phase = .invalid
            }
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    private func join(_ p: AccountSharing.InvitePreview) {
        // Already on the team: joining again keeps the name they have.
        guard !p.isMember else { return join(p, name: "") }
        phase = .ready(p)
        enteredName = myCoachName ?? ""
        askingName = p
    }

    /// An empty name is fine: the coach can add one later in the team's settings.
    private func join(_ p: AccountSharing.InvitePreview, name: String) {
        phase = .joining(p)
        Task {
            do {
                guard let teamID = try await AccountSharing.accept(token: token, name: name) else {
                    await PendingInvite.finished()
                    phase = .invalid
                    return
                }
                await PendingInvite.finished()
                if !p.isMember { Analytics.signal("sharing.account.joined", parameters: ["role": p.role.rawValue]) }
                if await store.openJoinedTeam(teamID) {
                    dismiss()
                } else {
                    phase = .joinedPending(p.teamName)
                }
            } catch {
                phase = .failed(error.localizedDescription)
            }
        }
    }
}
