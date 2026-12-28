//
//  FirstTimeSetup.swift
//  Lineup Builder
//
//  The two screens after the welcome cards: make an account (or not), then
//  name the first team. A new coach used to land in an "Unnamed Team" that was
//  made before they could sign in, so it stayed out of their account.
//

import SwiftUI
import UniformTypeIdentifiers

// MARK: - What comes next

nonisolated enum FirstTimeSetup {
    enum Step: Equatable {
        case cards
        case account
        /// Just signed in: the account's teams may still be on their way.
        case loadingTeams
        case team
        case done
    }

    /// Set once the cards have been seen, so a coach who leaves to confirm
    /// their email comes back to the account screen, not the first card.
    static let sawCardsKey = "stl.setup.sawCards"

    /// How long to wait for a new sign-in's teams before asking for a name.
    static let teamsWait: Duration = .seconds(10)

    /// The screen after the cards, or after signing in.
    /// - Parameters:
    ///   - declinedAccount: tapped Skip on the cards, or Not Now.
    ///   - teamsLoaded: the first sync since signing in has finished.
    ///   - hasTeam: there is a team with something in it on this device.
    ///   - teamIncoming: an invite or a shared file is waiting to open.
    static func next(signedIn: Bool, declinedAccount: Bool, teamsLoaded: Bool,
                     hasTeam: Bool, teamIncoming: Bool) -> Step {
        if teamIncoming { return .done }
        if signedIn {
            if hasTeam { return .done }
            return teamsLoaded ? .team : .loadingTeams
        }
        if !declinedAccount { return .account }
        return hasTeam ? .done : .team
    }
}

// MARK: - Shared layout

private struct SetupHeader: View {
    let icon: String
    let title: String
    let message: String

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Circle()
                    .fill(Color.blue.opacity(0.12))
                    .frame(width: 88, height: 88)
                Image(systemName: icon)
                    .font(.system(size: 38))
                    .foregroundStyle(.blue)
            }
            .accessibilityHidden(true)
            .padding(.bottom, 18)

            Text(title)
                .font(.system(size: 24, weight: .bold))
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
                .padding(.bottom, 8)

            Text(message)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
    }
}

// MARK: - Account

struct SetupAccountStep: View {
    let onNotNow: () -> Void

    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 28) {
                SetupHeader(icon: "laptopcomputer.and.iphone",
                            title: "Sync Teams Across Devices",
                            message: "Create a free account to plan on your phone, iPad or computer.")

                VStack(spacing: 12) {
                    SignInProviderButtons(busy: $busy, error: $error)

                    NavigationLink {
                        SignInView(startCreating: true, emailOnly: true)
                    } label: {
                        Label("Continue with Email", systemImage: "envelope")
                            .font(.system(size: 17, weight: .medium))
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .foregroundStyle(Color.primary)
                            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                    .disabled(busy)
                }

                if let error {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .font(.footnote)
                        .foregroundStyle(.red)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, 24)
            .padding(.top, 40)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 2) {
                Button(action: onNotNow) {
                    Text("Not Now")
                        .font(.headline)
                        .frame(maxWidth: 440, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .disabled(busy)
                Text("You can sign in later in Settings.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity)
            .padding(.bottom, 12)
            .background(Color(.systemBackground))
        }
    }
}

// MARK: - Team

struct SetupTeamStep: View {
    @EnvironmentObject private var store: LineupStore
    /// Where the team will be saved, for the note under the form.
    let signedIn: Bool
    let onDone: () -> Void

    @State private var name = ""
    @State private var color: Color = .blue
    @State private var innings = 7
    @State private var showingFilePicker = false
    @State private var importError: String?
    @FocusState private var nameFocused: Bool

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                SetupHeader(icon: "person.3.fill",
                            title: "Name Your Team",
                            message: "You can change this later")

                VStack(spacing: 0) {
                    HStack {
                        Text("Team Name")
                        TextField("e.g. Yankees", text: $name)
                            .multilineTextAlignment(.trailing)
                            .autocorrectionDisabled()
                            .submitLabel(.done)
                            .focused($nameFocused)
                    }
                    .frame(minHeight: 50)
                    Divider()
                    ColorPicker("Team Color", selection: $color, supportsOpacity: false)
                        .frame(minHeight: 50)
                    Divider()
                    HStack {
                        Text("Game Length")
                        Spacer()
                        Picker("Game Length", selection: $innings) {
                            ForEach(3...9, id: \.self) { Text("\($0) innings").tag($0) }
                        }
                        .labelsHidden()
                    }
                    .frame(minHeight: 50)
                }
                .padding(.horizontal, 16)
                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))

                Label(signedIn ? "Saves to your account" : "Saves on this device",
                      systemImage: signedIn ? "checkmark.icloud" : UIDevice.current.userInterfaceIdiom == .pad ? "ipad" : "iphone")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(.horizontal, 24)
            .padding(.top, 40)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 4) {
                Button(action: create) {
                    Text("Create Team")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.roundedRectangle(radius: 12))
                .disabled(trimmedName.isEmpty)

                Button { showingFilePicker = true } label: {
                    Text("Import a Team File")
                        .font(.subheadline)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(Rectangle())
                }
            }
            .padding(.horizontal, 24)
            .padding(.vertical, 8)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
            .background(Color(.systemBackground))
        }
        .fileImporter(isPresented: $showingFilePicker,
                      allowedContentTypes: [.init(filenameExtension: "stlteam") ?? .data],
                      onCompletion: importTeam)
        .alert("Couldn't Import Team", isPresented: Binding(get: { importError != nil },
                                                            set: { if !$0 { importError = nil } })) {
            Button("OK") {}
        } message: {
            Text(importError ?? "")
        }
    }

    private func create() {
        guard !trimmedName.isEmpty else { return }
        nameFocused = false
        store.startFirstTeam(name: trimmedName, color: color, gameInningCount: innings)
        Analytics.signal("setup.team", parameters: ["action": "created"])
        onDone()
    }

    private func importTeam(_ result: Result<URL, Error>) {
        guard case .success(let url) = result else { return }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else {
            importError = "Couldn't read the file. Try again."
            return
        }
        switch TeamImporter.parse(data: data) {
        case .success(let imported):
            store.startFirstTeam(importing: imported.team)
            Analytics.signal("setup.team", parameters: ["action": "imported"])
            onDone()
        case .failure(let failure):
            Analytics.signal("team.import.failed", parameters: ["reason": "\(failure)"])
            importError = failure.errorDescription ?? "Unknown error."
        }
    }
}

// MARK: - The first team

extension LineupStore {
    /// A team with something in it, wherever it's saved. Not the read-only
    /// iCloud copy of a team that moved to an account: signed in to a different
    /// account, that would leave the coach with nothing they can edit.
    var hasTeamOfTheirOwn: Bool {
        teams.contains { !$0.isUntouchedDefault && !isMovedElsewhere($0.id) }
    }

    /// The empty team every install starts with, when it's the one open.
    /// Never an account team: those were made on purpose.
    private var openBlankTeamID: UUID? {
        guard let team = teams.first(where: { $0.id == activeTeamID }),
              team.isUntouchedDefault, !accountTeamIDs.contains(team.id) else { return nil }
        return team.id
    }

    /// Names the coach's first team. Signed out, the empty team takes the
    /// details, so there is never a second one. Signed in, the team is made in
    /// the account and the empty one goes.
    func startFirstTeam(name: String, color: Color, gameInningCount: Int) {
        let blank = openBlankTeamID
        if let blank, !newTeamsGoToAccount {
            let coach = teams.first { $0.id == blank }?.coachName ?? ""
            updateTeamDetails(id: blank, name: name, color: color,
                              coachName: coach.isEmpty ? UIDevice.current.name : coach,
                              gameInningCount: gameInningCount)
            Analytics.signal("team.created", parameters: ["teamCount": "\(teams.count)", "storage": "cloudkit"])
            return
        }
        addTeam(name: name, color: color, gameInningCount: gameInningCount, replacing: blank)
    }

    /// The same, from a .stlteam file.
    func startFirstTeam(importing snapshot: Team) {
        let blank = openBlankTeamID
        addImportedTeam(snapshot)
        if let blank { deleteTeam(id: blank, signal: false) }
    }

    /// Opens a real team in place of the empty one, when iCloud brought some
    /// down during setup. (Account teams do this in `applySyncOutcome`.)
    func leaveBlankTeam() {
        guard let blank = openBlankTeamID,
              let real = teams.first(where: { !$0.isUntouchedDefault }) else { return }
        switchTeam(to: real.id)
        deleteTeam(id: blank, signal: false)
    }
}
