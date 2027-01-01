//
//  TeamSettingsPages.swift
//  Lineup Builder
//
//  One team's pages inside Settings. Every page saves as you go, and works on
//  the team it was opened for, whether or not that team is the open one.
//
//  On an account team someone else owns, the settings are the head coach's: the
//  page shows them but doesn't open them, and leaving replaces deleting.
//

import SwiftUI
import TipKit
import UniformTypeIdentifiers

/// A row's icon in the accent color and its words in the text color. A Button
/// tints both and a plain Label in a List doesn't, so without this rows that
/// push and rows that open something don't match.
struct SettingsLabel: View {
    let title: String
    let systemImage: String

    init(_ title: String, systemImage: String) {
        self.title = title
        self.systemImage = systemImage
    }

    var body: some View {
        Label {
            Text(title).foregroundStyle(Color.primary)
        } icon: {
            Image(systemName: systemImage).foregroundStyle(Color.accentColor)
        }
    }
}

// MARK: - Saving as you go

private struct SavesAsYouGo<Value: Equatable>: ViewModifier {
    let value: Value
    /// Must do nothing when nothing changed: it also runs on the way out.
    let save: () -> Void
    @Environment(\.scenePhase) private var scenePhase
    @State private var pending: Task<Void, Never>?

    func body(content: Content) -> some View {
        content
            // A pause, so a run of taps or keystrokes is one save and one upload.
            .onChange(of: value) { _, _ in
                pending?.cancel()
                pending = Task {
                    try? await Task.sleep(for: .milliseconds(500))
                    if !Task.isCancelled { save() }
                }
            }
            .onChange(of: scenePhase) { _, phase in if phase != .active { finish() } }
            .onDisappear(perform: finish)
    }

    private func finish() {
        pending?.cancel()
        save()
    }
}

extension View {
    func savesAsYouGo<Value: Equatable>(_ value: Value, save: @escaping () -> Void) -> some View {
        modifier(SavesAsYouGo(value: value, save: save))
    }
}

// MARK: - What a team says about itself

extension Team {
    var displayName: String { name.isEmpty ? "Unnamed Team" : name }

    /// "6 innings, 9 fielders"
    var formatSummary: String {
        let fielders = 9 + (fairPlayConfig.outfielderCount - 3)
            - (fairPlayConfig.noPitcher ? 1 : 0) - (fairPlayConfig.noCatcher ? 1 : 0)
        return "\(gameInningCount) innings, \(fielders) fielders"
    }

    /// Off, Default or Custom. The positions on the field don't count: they're
    /// the game format.
    var fairPlaySummary: String {
        guard fairPlayConfig.hasRuleOn else { return "Off" }
        var rules = fairPlayConfig
        rules.pausedRules = nil
        return rules == rules.resetToDefaults().limited(toInnings: gameInningCount) ? "Default" : "Custom"
    }

    /// "6 innings. Fair play on."
    var playsSummary: String {
        "\(gameInningCount) innings. Fair play \(fairPlayConfig.hasRuleOn ? "on" : "off")."
    }

    /// Off, Little League (the preset, untouched) or Custom.
    var pitchingSummary: String {
        guard pitchingConfig.rulesEnabled else { return "Off" }
        var preset = PitchingConfig()
        preset.applyLittleLeaguePreset()
        return pitchingConfig.ageLimits == preset.ageLimits && !pitchingConfig.weeklyLimitEnabled
            ? "Little League" : "Custom"
    }

    /// How many innings of the working lineup have someone in a position.
    var lastAssignedInning: Int {
        (lineup.innings.lastIndex { !$0.assignments.isEmpty } ?? -1) + 1
    }
}

extension LineupStore {
    /// Joined someone else's team: leaving replaces deleting.
    func isJoinedTeam(_ id: UUID) -> Bool {
        if let access = access(for: id) { return !access.isOwner }
        return teams.first { $0.id == id }?.isSharedParticipant ?? false
    }

    /// The line under a team in Settings: whose it is, and whether it's open.
    func settingsSubtitle(for team: Team) -> String {
        let whose: String
        if isMovedElsewhere(team.id) {
            whose = "Moved to an account"
        } else if let access = access(for: team.id), !access.isOwner {
            whose = "Shared by \(access.ownerDisplayName)"
        } else if team.isSharedParticipant {
            whose = "Shared with you"
        } else {
            whose = "Head coach"
        }
        return team.id == activeTeamID ? "\(whose). Open now." : whose
    }
}

// MARK: - The team

struct TeamPage: View {
    let teamID: UUID

    @EnvironmentObject private var store: LineupStore
    @EnvironmentObject private var purchaseManager: PurchaseManager
    @State private var showingPaywall = false
    @State private var editingName = false
    @State private var enteredName = ""
    @State private var savingName = false
    @State private var nameError: String?

    private var team: Team? { store.teams.first { $0.id == teamID } }
    private var access: TeamAccess? { store.access(for: teamID) }
    private var locked: Bool { !store.canChangeTeamSettings(teamID) }
    /// Joined through iCloud, where the sharing screen is CloudKit's.
    private var isReceived: Bool { team?.isSharedParticipant ?? false }

    private var myName: String {
        if let access, !access.isOwner { return access.myName ?? "" }
        return team?.coachName ?? ""
    }

    var body: some View {
        List {
            if let team {
                headerSection(team)
                if locked {
                    coachesSection
                    playsSection(team)
                } else {
                    playsSection(team)
                    coachesSection
                }
                TeamAccountSection(teamID: teamID)
                Section {
                    NavigationLink(value: SettingsRoute.backup(teamID)) {
                        Label(store.isJoinedTeam(teamID) ? "Backup and Leave" : "Backup and Delete",
                              systemImage: "archivebox")
                    }
                } footer: {
                    if store.accountTeamIDs.contains(teamID), store.movingTeamID != teamID, !locked {
                        Text("Saved to your account.")
                    }
                }
            }
        }
        .navigationTitle(team?.displayName ?? "Team")
        .navigationBarTitleDisplayMode(.inline)
        .fullScreenCover(isPresented: $showingPaywall) {
            ProGate(source: "shared_teams", navTitle: "Shared Teams")
                .environmentObject(purchaseManager)
        }
        .alert("Your Name", isPresented: $editingName) {
            TextField("Coach name", text: $enteredName)
                .textInputAutocapitalization(.words)
            Button("Save", action: saveName)
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("What the other coaches on \(team?.displayName ?? "this team") see.")
        }
        .alert("Couldn't Save Your Name", isPresented: Binding(get: { nameError != nil }, set: { if !$0 { nameError = nil } })) {
            Button("OK") {}
        } message: {
            Text(nameError ?? "")
        }
    }

    @ViewBuilder
    private func headerSection(_ team: Team) -> some View {
        Section {
            if locked {
                header(team)
            } else {
                NavigationLink(value: SettingsRoute.teamInfo(teamID)) { header(team) }
                    .accessibilityHint("Edits the team's name and color")
            }
        }
    }

    private func header(_ team: Team) -> some View {
        HStack(spacing: 14) {
            Circle()
                .fill(team.color)
                .frame(width: 48, height: 48)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(team.displayName)
                    .font(.title3.weight(.semibold))
                Text(headerLine(team))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !locked {
                Spacer(minLength: 8)
                Text("Edit").foregroundStyle(Color.accentColor)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func headerLine(_ team: Team) -> String {
        if let access, !access.isOwner {
            let owner = access.ownerDisplayName
            let first = owner == "the head coach" ? "Shared by the head coach." : "\(owner) is the head coach."
            return first + (access.canEdit ? " You can edit lineups." : " You can view lineups.")
        }
        let players = team.players.count == 1 ? "1 player." : "\(team.players.count) players."
        if store.isMovedElsewhere(teamID) { return "\(players) Moved to an account." }
        return players + (isReceived ? " Shared with you." : " You are the head coach.")
    }

    // MARK: How it plays

    private func playsSection(_ team: Team) -> some View {
        Section {
            ruleRow("Game Format", team.formatSummary, "diamond", .gameFormat(teamID))
            ruleRow("Fair Play", team.fairPlaySummary, "checkmark.shield", .fairPlay(teamID))
            ruleRow("Pitch Counts", team.pitchingSummary, "figure.baseball", .pitching(teamID))
        } header: {
            Text(locked ? "Set by \(access?.ownerDisplayName ?? "the head coach")" : "How This Team Plays")
        } footer: {
            if locked { Text("Only the head coach can change these.") }
        }
    }

    @ViewBuilder
    private func ruleRow(_ title: String, _ value: String, _ symbol: String, _ route: SettingsRoute) -> some View {
        let content = LabeledContent {
            Text(value)
        } label: {
            Label(title, systemImage: symbol)
        }
        if locked { content } else { NavigationLink(value: route) { content } }
    }

    // MARK: Coaches

    private var coachesSection: some View {
        Section {
            sharingRow

            Button {
                enteredName = myName
                editingName = true
            } label: {
                HStack {
                    SettingsLabel("Your Name Here", systemImage: "person")
                    Spacer()
                    if savingName {
                        ProgressView()
                    } else {
                        Text(myName.isEmpty ? "Add" : myName)
                            .foregroundStyle(Color.secondary)
                            .lineLimit(1)
                    }
                }
            }
            .disabled(savingName)
        } header: {
            Text("Coaches")
        } footer: {
            Text("Other coaches see your name on lineups you finalize.")
        }
    }

    /// The one way into sharing. A team this coach joined, or one that's already
    /// shared, is never paywalled: it's the only place to see who has access,
    /// and removing coaches and stopping sharing are free (Merge 4, decision 3).
    @ViewBuilder
    private var sharingRow: some View {
        let onAccount = store.accountTeamIDs.contains(teamID)
        if !onAccount && !isReceived && !store.isCloudKitShareable(teamID) {
            LabeledContent {
                Text("Not available")
            } label: {
                Label("Assistant Coaches", systemImage: "person.2")
            }
            .foregroundStyle(.secondary)
        } else if purchaseManager.isPro || isReceived || (onAccount && (access.map { !$0.isOwner || $0.isShared } ?? false)) {
            NavigationLink(value: SettingsRoute.coaches(teamID)) {
                LabeledContent {
                    if let access { Text("\(access.coaches.count)") }
                } label: {
                    Label(store.isJoinedTeam(teamID) ? "Shared with You" : "Assistant Coaches", systemImage: "person.2")
                }
            }
            .tourTip(Tour.secondGame.currentTip as? ShareTeamTip, arrowEdge: .top)
        } else {
            Button {
                showingPaywall = true
            } label: {
                HStack {
                    SettingsLabel("Assistant Coaches", systemImage: "person.2")
                    Spacer()
                    Image(systemName: "lock.fill")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                        .accessibilityLabel("Pro")
                }
            }
            .tourTip(Tour.secondGame.currentTip as? ShareTeamTip, arrowEdge: .top)
        }
    }

    private func saveName() {
        guard let name = AccountSharing.nameToSave(enteredName, current: myName) else { return }
        guard let access, !access.isOwner else {
            if store.accountTeamIDs.contains(teamID) {
                store.updateTeamInfo(id: teamID, coachName: name)
            } else {
                // iCloud teams never sync this: each device names its own coach.
                store.setCoachName(name, teamID: teamID)
            }
            return
        }
        savingName = true
        Task {
            do {
                try await AccountSharing.setMyName(team: teamID, name: name)
                Analytics.signal("sharing.account.nameChanged")
                await store.syncAccountAndWait()
            } catch {
                nameError = error.localizedDescription
            }
            savingName = false
        }
    }
}

// MARK: - Moving a team to the account

/// Shown only until the team is in the account (Merge 1), and only signed in.
/// A received team isn't the coach's to move, so it gets no row.
private struct TeamAccountSection: View {
    let teamID: UUID

    @EnvironmentObject private var store: LineupStore
    @State private var confirming = false
    @State private var outcome: Outcome?

    private struct Outcome: Identifiable {
        let id = UUID()
        let title: String
        let message: String
    }

    private var team: Team? { store.teams.first { $0.id == teamID } }
    private var moving: Bool { store.movingTeamID == teamID }
    private var visible: Bool {
        store.accountSync != nil && team?.isSharedParticipant == false
            && (moving || !store.accountTeamIDs.contains(teamID))
    }

    var body: some View {
        // The alert outlives the row, which goes once the move succeeds.
        Group {
            if visible || outcome != nil {
                Section {
                    row
                } footer: {
                    Text(store.isMovedElsewhere(teamID)
                         ? "This team was moved to an account on another device. This copy is read-only."
                         : "Save this team to your Stack the Lineup account so it's there wherever you sign in.")
                }
            }
        }
        .alert(item: $outcome) { outcome in
            Alert(title: Text(outcome.title), message: Text(outcome.message), dismissButton: .default(Text("OK")))
        }
    }

    @ViewBuilder
    private var row: some View {
        if moving {
            HStack(spacing: 10) {
                ProgressView()
                Text("Moving to Your Account…").foregroundStyle(.secondary)
            }
        } else if store.accountTeamIDs.contains(teamID) {
            Label("In Your Account", systemImage: "checkmark.icloud")
        } else if store.isMovedElsewhere(teamID) {
            Label("Moved to an Account", systemImage: "icloud.and.arrow.up").foregroundStyle(.secondary)
        } else {
            Button {
                confirming = true
            } label: {
                Label("Move to My Account", systemImage: "icloud.and.arrow.up")
            }
            .disabled(store.movingTeamID != nil)
            .confirmationDialog("Move \"\(team?.displayName ?? "")\" to Your Account?",
                                isPresented: $confirming, titleVisibility: .visible) {
                Button("Move to My Account", action: move)
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Your players, lineups, and game history are copied to your account and checked before anything changes. A backup stays on this device. If the move can't be confirmed, your team stays where it is.")
            }
        }
    }

    private func move() {
        let name = team?.displayName ?? "This team"
        Task {
            switch await store.moveTeamToAccount(teamID) {
            case .moved:
                outcome = Outcome(title: "Team Moved", message: "\"\(name)\" is now saved to your account.")
            case .blocked(let block):
                outcome = Outcome(title: "Can't Move This Team", message: block.message)
            case .failed(let message):
                outcome = Outcome(title: "Team Not Moved", message: message)
            }
        }
    }
}

// MARK: - Name and color

struct TeamInfoPage: View {
    let teamID: UUID

    @EnvironmentObject private var store: LineupStore
    @State private var name = ""
    @State private var color: Color = .blue
    /// What's saved, so a visit that changes nothing saves nothing.
    @State private var loaded: Edit?

    private struct Edit: Equatable { var name: String; var color: Color }
    private var edit: Edit { Edit(name: name.trimmingCharacters(in: .whitespaces), color: color) }

    var body: some View {
        Form {
            Section {
                LabeledContent("Team Name") {
                    TextField("e.g. Yankees", text: $name)
                        .multilineTextAlignment(.trailing)
                        .autocorrectionDisabled()
                }
                ColorPicker("Team Color", selection: $color, supportsOpacity: false)
            } footer: {
                Text(edit.name.isEmpty ? "A team needs a name. The last one is kept until you type another."
                     : "Name and color print on every PDF.")
            }
        }
        .navigationTitle("Name and Color")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            guard loaded == nil, let team = store.teams.first(where: { $0.id == teamID }) else { return }
            name = team.name
            color = team.color
            loaded = Edit(name: team.name.trimmingCharacters(in: .whitespaces), color: team.color)
        }
        .savesAsYouGo(edit) {
            guard let loaded, edit != loaded, !edit.name.isEmpty || edit.color != loaded.color else { return }
            self.loaded = edit
            store.updateTeamInfo(id: teamID, name: edit.name, color: edit.color)
        }
    }
}

// MARK: - Game format

struct GameFormatPage: View {
    let teamID: UUID

    @EnvironmentObject private var store: LineupStore
    /// A shorter length waiting on the coach, because it would clear positions.
    @State private var shortenTo: Int?

    private var team: Team { store.teams.first { $0.id == teamID } ?? Team() }

    var body: some View {
        Form {
            Section {
                Picker("Game Length", selection: Binding(get: { team.gameInningCount }, set: setLength)) {
                    ForEach(3...9, id: \.self) { Text("\($0) innings").tag($0) }
                }
                .confirmationDialog("Shorten game?",
                                    isPresented: Binding(get: { shortenTo != nil }, set: { if !$0 { shortenTo = nil } }),
                                    titleVisibility: .visible, presenting: shortenTo) { length in
                    Button("Shorten to \(length) Innings", role: .destructive) {
                        store.updateGameInningCount(length, for: teamID)
                    }
                    Button("Cancel", role: .cancel) {}
                } message: { length in
                    Text("Your current lineup has positions assigned through inning \(team.lastAssignedInning). Shortening to \(length) innings will remove those assignments. Past archived games are not affected.")
                }
            } footer: {
                Text("Games you have already archived keep their original length.")
            }

            Section {
                Toggle("Pitcher", isOn: position(\.noPitcher))
                Toggle("Catcher", isOn: position(\.noCatcher))
                Picker("Outfielders", selection: Binding(
                    get: { team.fairPlayConfig.outfielderCount },
                    set: { count in change { $0.outfielderCount = count } }
                )) {
                    Text("3 (LF / CF / RF)").tag(3)
                    Text("4 (LF / LCF / RCF / RF)").tag(4)
                }
            } header: {
                Text("Positions on the Field")
            } footer: {
                Text("Turn a position off if your league doesn't use it. Auto-Fill skips it and it won't show as an open spot.")
            }
        }
        .navigationTitle("Game Format")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func setLength(_ length: Int) {
        if length < team.gameInningCount, team.lastAssignedInning > length {
            shortenTo = length
        } else {
            store.updateGameInningCount(length, for: teamID)
        }
    }

    /// The model stores the positions that are off; the switches say what's on.
    private func position(_ off: WritableKeyPath<FairPlayConfig, Bool>) -> Binding<Bool> {
        Binding(get: { !team.fairPlayConfig[keyPath: off] },
                set: { isOn in change { $0[keyPath: off] = !isOn } })
    }

    private func change(_ edit: (inout FairPlayConfig) -> Void) {
        var config = team.fairPlayConfig
        edit(&config)
        store.updateFairPlayConfig(config, for: teamID)
    }
}

// MARK: - Coaches

/// Account teams and iCloud teams are shared by different systems.
struct TeamCoachesPage: View {
    let teamID: UUID
    @EnvironmentObject private var store: LineupStore
    @State private var summary: String?

    var body: some View {
        if store.accountTeamIDs.contains(teamID) {
            AccountSharingView(teamID: teamID)
        } else {
            TeamSharingView(teamID: teamID, summary: $summary)
        }
    }
}

// MARK: - Reading a team file

private extension TeamImporter {
    /// The team in a picked file, or what to tell the coach. Nil when they
    /// backed out of the picker.
    static func read(_ result: Result<URL, Error>) -> Result<ImportedTeam, FileProblem>? {
        guard case .success(let url) = result else { return nil }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else {
            Analytics.signal("team.import.failed", parameters: ["reason": "read_error"])
            return .failure(FileProblem(message: "Couldn't read the file. Try again."))
        }
        switch parse(data: data) {
        case .success(let imported):
            return .success(imported)
        case .failure(let failure):
            Analytics.signal("team.import.failed", parameters: ["reason": "\(failure)"])
            return .failure(FileProblem(message: failure.errorDescription ?? "Unknown error."))
        }
    }
}

private struct FileProblem: Error { let message: String }

/// The file picker, the preview it leads to, and the error when it can't.
private struct TeamFilePicker: ViewModifier {
    @Binding var isPresented: Bool
    let purpose: TeamImportView.Purpose
    let onDone: () -> Void

    @EnvironmentObject private var store: LineupStore
    @EnvironmentObject private var purchaseManager: PurchaseManager
    @State private var imported: TeamImporter.ImportedTeam?
    @State private var problem: String?

    func body(content: Content) -> some View {
        content
            .fileImporter(isPresented: $isPresented,
                          allowedContentTypes: [.init(filenameExtension: "stlteam") ?? .data]) { result in
                switch TeamImporter.read(result) {
                case .success(let team)?:
                    // Let the picker finish closing before the preview opens.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { imported = team }
                case .failure(let failure)?: problem = failure.message
                case nil: break
                }
            }
            .sheet(item: $imported) { team in
                TeamImportView(imported: team, purpose: purpose) { _ in onDone() }
                    .environmentObject(store)
                    .environmentObject(purchaseManager)
            }
            .alert("Couldn't Import Team", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                Button("OK") {}
            } message: {
                Text(problem ?? "")
            }
    }
}

// MARK: - Backup and delete

struct TeamBackupPage: View {
    let teamID: UUID

    @EnvironmentObject private var store: LineupStore
    @State private var shareItem: ExportFile?
    @State private var pickingFile = false
    @State private var confirmingClear = false
    @State private var confirmingDelete = false

    private struct ExportFile: Identifiable {
        let id = UUID()
        let data: Data
        let filename: String
    }

    private var team: Team { store.teams.first { $0.id == teamID } ?? Team() }
    private var joined: Bool { store.isJoinedTeam(teamID) }
    private var isOnlyTeam: Bool { store.teams.count <= 1 }
    /// Replacing rewrites the team's settings too, so it follows their rules.
    private var canReplace: Bool { !joined && store.canChangeTeamSettings(teamID) && !team.isReadOnly }
    /// The roster on a joined team is the head coach's to wipe, not an assistant's.
    private var canClear: Bool { canReplace && !team.players.isEmpty }

    var body: some View {
        List {
            Section {
                Button(action: exportTeam) {
                    row("Export \(team.displayName)", "Players, lineups and game history", "square.and.arrow.up")
                }
                if !team.players.isEmpty {
                    Button(action: exportRoster) {
                        row("Export Roster Only", "Players only, to start another team", "person.2")
                    }
                }
            } header: {
                Text("Save a Copy")
            }

            if canReplace { startOverSection }

            deleteSection
        }
        .navigationTitle(joined ? "Backup and Leave" : "Backup and Delete")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $shareItem) { ShareSheet(items: [$0.data], filename: $0.filename) }
        .modifier(TeamFilePicker(isPresented: $pickingFile, purpose: .replace(teamID), onDone: {}))
    }

    private func row(_ title: String, _ detail: String, _ symbol: String) -> some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(Color.primary)
                Text(detail).font(.footnote).foregroundStyle(Color.secondary)
            }
        } icon: {
            Image(systemName: symbol)
        }
    }

    private var startOverSection: some View {
        Section {
            Button {
                pickingFile = true
            } label: {
                SettingsLabel("Replace from a File", systemImage: "square.and.arrow.down")
            }
            if canClear {
                Button(role: .destructive) {
                    confirmingClear = true
                } label: {
                    Label("Clear the Roster", systemImage: "person.slash")
                        .foregroundStyle(Color.red)
                }
                .confirmationDialog("Clear the \(team.displayName) Roster?", isPresented: $confirmingClear, titleVisibility: .visible) {
                    Button("Clear the Roster", role: .destructive) { store.clearAllPlayers(teamID: teamID) }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text("This removes \(team.players.count == 1 ? "1 player" : "\(team.players.count) players") and the current lineup. This cannot be undone.")
                }
            }
        } header: {
            Text("Start Over")
        } footer: {
            if canClear { Text("Clearing the roster keeps your game history.") }
        }
    }

    private var deleteSection: some View {
        let title = "\(joined ? "Leave" : "Delete") \(team.displayName)"
        return Section {
            Button(role: .destructive) {
                confirmingDelete = true
            } label: {
                Text(title).frame(maxWidth: .infinity)
            }
            .disabled(isOnlyTeam)
            .confirmationDialog("\(title)?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                Button(joined ? "Leave Team" : "Delete Team", role: .destructive) {
                    // For a joined account team this leaves it (the sync calls
                    // leave_team); the head coach's team is untouched.
                    store.deleteTeam(id: teamID)
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(joined
                     ? "\"\(team.displayName)\" leaves this device and your account. The head coach can invite you again."
                     : "This will permanently delete \"\(team.displayName)\" and all its data.")
            }
        } footer: {
            if isOnlyTeam {
                Text("This is your only team. Add another one first.")
            } else if joined {
                Text("You'll lose access on every device. The team, its players and history stay with the head coach.")
            } else {
                Text("Removes the players, lineups and game history for \(team.displayName). Your other teams are not affected.")
            }
        }
    }

    private func exportTeam() {
        guard let data = TeamExporter.export(team: team) else { return }
        shareItem = ExportFile(data: data, filename: TeamExporter.filename(teamName: team.name))
        Analytics.signal("team.exported", parameters: [
            "player_count": "\(team.players.count)",
            "game_count": "\(team.gameLogs.count)"
        ])
    }

    private func exportRoster() {
        guard let data = RosterExporter.export(players: team.players, teamName: team.name) else { return }
        shareItem = ExportFile(data: data, filename: RosterExporter.filename(teamName: team.name))
        Analytics.signal("roster.export.completed", parameters: ["playerCount": "\(team.players.count)"])
    }
}

// MARK: - Add a team

struct AddTeamPage: View {
    /// Opens the new team's page.
    let onAdded: (UUID) -> Void

    @EnvironmentObject private var store: LineupStore
    @EnvironmentObject private var purchaseManager: PurchaseManager
    @State private var addingTeam = false
    @State private var pickingFile = false
    @State private var teamsBefore: Set<UUID> = []

    var body: some View {
        List {
            Section {
                Button {
                    teamsBefore = Set(store.teams.map(\.id))
                    addingTeam = true
                } label: {
                    Label("Start a New Team", systemImage: "plus.circle")
                }
                Button {
                    teamsBefore = Set(store.teams.map(\.id))
                    pickingFile = true
                } label: {
                    Label("Import a Team File", systemImage: "square.and.arrow.down")
                }
            } footer: {
                Text("A team file ends in .stlteam. Export one from Backup and Delete on any team.")
            }

            Section("Join a Team") {
                Label("Open the invite link your head coach sent you. The team shows up here once you join.",
                      systemImage: "link")
                    .foregroundStyle(.secondary)
            }
        }
        .navigationTitle("Add a Team")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $addingTeam, onDismiss: openAdded) {
            TeamFormView()
                .environmentObject(purchaseManager)
        }
        .modifier(TeamFilePicker(isPresented: $pickingFile, purpose: .add, onDone: openAdded))
    }

    private func openAdded() {
        if let id = store.activeTeamID, !teamsBefore.contains(id) { onAdded(id) }
    }
}
