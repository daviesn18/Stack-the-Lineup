import CloudKit
import SwiftUI
import TipKit
import UniformTypeIdentifiers

// MARK: - Players List

struct PlayersView: View {
    @EnvironmentObject var store: LineupStore
    @EnvironmentObject var purchaseManager: PurchaseManager
    @EnvironmentObject var account: AccountManager
    @Environment(\.verticalSizeClass) var verticalSizeClass
    @Environment(\.horizontalSizeClass) var horizontalSizeClass

    /// When the coach last closed the account card (seconds since 1970; 0 =
    /// never). It comes back after `AccountPromptCard.snoozeDays`, and goes
    /// for good once they sign in.
    @AppStorage("accountPromptDismissedAt") private var accountPromptDismissedAt: Double = 0
    @State private var signInStart: SignInStart?

    /// True when the Players tab is the one on screen. The iPad dashboard
    /// embeds this view and leaves it at the default; its tour anchors are
    /// stood down separately by the `horizontalSizeClass != .regular` guard.
    var isTourTabActive: Bool = true

    @State private var showingAddPlayer = false
    @State private var playerToEdit: Player?
    @State private var showingClearConfirmation = false
    @State private var showingSettings = false
    @State private var showingTips = false
    @State private var showingAddTeam = false
    @State private var showingEditTeam = false
    @State private var showingTeamSwitcher = false

    // Bulk add flow
    @State private var showingBulkAdd = false

    // Collapsible card disclosures (default closed, one-time setup)
    @State private var teamOpen = false
    @State private var addOpen = false

    // Tip overlay driven by parent iPhoneTabView

    // Roster import flow
    @State private var showingImportInstructions = false
    @State private var showingFileImporter = false
    @State private var parsedImport: ParsedImport?
    @State private var importError: ImportErrorWrapper?
    @State private var completionPrompt: CompletionPrompt?

    private var isReadOnly: Bool { store.activeTeam.isReadOnly }

    /// Which screen the sign-in sheet opens on.
    private enum SignInStart: String, Identifiable {
        case create, signIn
        var id: String { rawValue }
    }

    /// Signed out, the account has finished loading (so a signed-in coach
    /// never sees it flash at launch), and not snoozed.
    private var showsAccountPrompt: Bool {
        guard account.isLoaded, !account.isSignedIn else { return false }
        guard accountPromptDismissedAt > 0 else { return true }
        let snoozedUntil = Date(timeIntervalSince1970: accountPromptDismissedAt)
            .addingTimeInterval(AccountPromptCard.snoozeDays * 86_400)
        return Date() >= snoozedUntil
    }

    private struct ParsedImport: Identifiable {
        let id = UUID()
        let filename: String
        let players: [RosterImporter.ImportedPlayer]
    }

    private struct ImportErrorWrapper: Identifiable {
        let id = UUID()
        let message: String
    }

    private struct CompletionPrompt: Identifiable {
        let id = UUID()
        let count: Int
        let firstImportedPlayerID: UUID?
    }

    var body: some View {
        NavigationStack {
            playerList
            .navigationTitle("Players")
            .navigationBarTitleDisplayMode(verticalSizeClass == .compact ? .inline : .large)
            .toolbar { toolbarContent }
            .sheet(isPresented: $showingBulkAdd) {
                BulkAddPlayersView()
                    .environmentObject(store)
            }
            .sheet(isPresented: $showingAddPlayer) {
                PlayerFormView(mode: .add)
            }
            .sheet(item: $playerToEdit) { player in
                PlayerFormView(mode: .edit(player))
            }
            .sheet(isPresented: $showingSettings) {
                SettingsView()
            }
            .sheet(isPresented: $showingTips) {
                PageTipsView(page: .players)
            }
            .sheet(isPresented: $showingAddTeam) {
                TeamFormView(mode: .add)
                    .environmentObject(purchaseManager)
            }
            .sheet(isPresented: $showingEditTeam) {
                TeamFormView(mode: .edit(store.activeTeamID ?? UUID()))
                    .environmentObject(purchaseManager)
            }
            .sheet(isPresented: $showingTeamSwitcher) {
                TeamSwitcherSheet(
                    onAddTeam: {
                        showingTeamSwitcher = false
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                            showingAddTeam = true
                        }
                    }
                )
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
            }
            .sheet(isPresented: $showingImportInstructions) {
                RosterImportInstructionsView {
                    showingFileImporter = true
                }
                .presentationDetents([.large])
                .presentationDragIndicator(.visible)
            }
            .fileImporter(
                isPresented: $showingFileImporter,
                allowedContentTypes: [UTType.commaSeparatedText, UTType.data],
                allowsMultipleSelection: false,
                onCompletion: handleFileImporterResult
            )
            .sheet(item: $parsedImport) { parsed in
                RosterImportView(
                    parsedPlayers: parsed.players,
                    sourceFilename: parsed.filename
                ) { playersToImport in
                    commitImport(playersToImport)
                }
                .environmentObject(store)
            }
            .sheet(item: $completionPrompt) { prompt in
                RosterCompletionPromptView(importedCount: prompt.count) {
                    if let firstID = prompt.firstImportedPlayerID,
                       let player = store.players.first(where: { $0.id == firstID }) {
                        playerToEdit = player
                    }
                }
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
            }
            .alert(item: $importError) { wrapper in
                Alert(
                    title: Text("Couldn't Import Roster"),
                    message: Text(wrapper.message),
                    dismissButton: .default(Text("OK"))
                )
            }
            .sheet(item: $signInStart) { start in
                NavigationStack {
                    SignInView(startCreating: start == .create)
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button("Cancel") { signInStart = nil }
                            }
                        }
                }
                .environmentObject(account)
            }
        }
    }

    private var playerList: some View {
        List {
            accountPromptSection
            teamCardSection
            playerRowsSection
            emptyStateSection
            clearAllSection
        }
    }

    @ViewBuilder
    private var accountPromptSection: some View {
        if showsAccountPrompt {
            Section {
                AccountPromptCard(
                    signingBackIn: !store.accountTeamIDs.isEmpty,
                    onCreate: {
                        Analytics.signal("account.prompt.tapped", parameters: ["action": "create"])
                        signInStart = .create
                    },
                    onSignIn: {
                        Analytics.signal("account.prompt.tapped", parameters: ["action": "signIn"])
                        signInStart = .signIn
                    },
                    onDismiss: {
                        Analytics.signal("account.prompt.dismissed")
                        withAnimation { accountPromptDismissedAt = Date().timeIntervalSince1970 }
                    }
                )
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 0, trailing: 16))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }
        }
    }

    @ViewBuilder
    private var teamCardSection: some View {
        Section {
            TeamCardView(
                isOpen: $teamOpen,
                onSettings: { showingEditTeam = true },
                onSwitch: { showingTeamSwitcher = true },
                onAddTeam: { showingAddTeam = true }
            )
            .tourTip(Tour.players.currentTip as? PlayersTeamSetupTip, arrowEdge: .top,
                     enabled: horizontalSizeClass != .regular && isTourTabActive)
            // Re-entry hint for coaches who skipped the welcome. It wants to point
            // at the profile icon that opens Settings, but that lives in a nav-bar ToolbarItem where
            // popoverTip won't present (see [[tipkit-toolbar-anchor-fails]]), so it
            // anchors here on the team card just below it — the copy names Settings.
            // Gated on the Players arc being exhausted (`currentTip == nil`) so it
            // never fires alongside an arc-1 tip, including the PlayersTeamSetupTip
            // that shares this anchor. (iPad points at its content gear directly.)
            .tourTip(TourInSettingsTip(), arrowEdge: .top,
                     enabled: horizontalSizeClass != .regular && isTourTabActive
                         && Tour.players.currentTip == nil)
            .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)

            if isReadOnly {
                ReadOnlyBanner()
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
            } else if !store.players.isEmpty {
                // With no players yet, the empty state below has the buttons.
                addPlayersCard
            }
        }
    }

    @ViewBuilder
    private var playerRowsSection: some View {
        if !store.players.isEmpty {
            let deleteAction: ((IndexSet) -> Void)? = isReadOnly ? nil : { offsets in
                store.deletePlayer(at: offsets)
            }
            Section {
                ForEach(store.players) { player in
                    PlayerRosterRow(player: player, isReadOnly: isReadOnly) {
                        playerToEdit = player
                    }
                    .alignmentGuide(.listRowSeparatorLeading) { _ in 68 }
                }
                .onDelete(perform: deleteAction)
            } header: {
                Text("Roster · \(store.players.count) \(store.players.count == 1 ? "player" : "players")")
            }
        }
    }

    @ViewBuilder
    private var emptyStateSection: some View {
        if store.players.isEmpty {
            if isReadOnly {
                ContentUnavailableView("No Players Yet", systemImage: "person.badge.plus")
                    .listRowBackground(Color.clear)
            } else {
                addFirstPlayers
            }
        }
    }

    @ViewBuilder
    private var clearAllSection: some View {
        if !store.players.isEmpty && !isReadOnly {
            Section {
                Button(role: .destructive) {
                    showingClearConfirmation = true
                } label: {
                    HStack {
                        Spacer()
                        Label("Clear All Players", systemImage: "person.slash")
                        Spacer()
                    }
                }
                .confirmationDialog("Clear All Players", isPresented: $showingClearConfirmation, titleVisibility: .visible) {
                    Button("Clear All Players", role: .destructive) {
                        store.clearAllPlayers()
                    }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text("This will remove all players and clear the entire lineup. This cannot be undone.")
                }
            }
        }
    }

    private var addFirstPlayers: some View {
        ContentUnavailableView {
            Label("Add Your Players", systemImage: "person.badge.plus")
        } description: {
            Text("Add manually or import from GameChanger")
                .fixedSize(horizontal: false, vertical: true)   // narrow iPad column
        } actions: {
            VStack(spacing: 8) {
                Menu {
                    Button { showingAddPlayer = true } label: {
                        Label("New Player", systemImage: "person.badge.plus")
                    }
                    Button { showingBulkAdd = true } label: {
                        Label("Bulk Add", systemImage: "list.bullet")
                    }
                } label: {
                    Text("Add Players")
                        .font(.headline)
                        .frame(maxWidth: 280, minHeight: 36)
                }
                .buttonStyle(.borderedProminent)
                .tourTip(Tour.players.currentTip as? PlayersAddTip, arrowEdge: .top,
                         enabled: horizontalSizeClass != .regular && isTourTabActive)

                Button {
                    Analytics.signal("roster.import.started")
                    showingImportInstructions = true
                } label: {
                    Text("Import Roster")
                        .font(.headline)
                        .frame(maxWidth: 280, minHeight: 36)
                }
                .buttonStyle(.bordered)
                .tourTip(Tour.players.currentTip as? PlayersImportTip, arrowEdge: .top,
                         enabled: horizontalSizeClass != .regular && isTourTabActive)
            }
        }
        .listRowBackground(Color.clear)
    }

    private var addPlayersCard: some View {
        VStack(spacing: 0) {
            // Header row — toggles the disclosure
            Button {
                withAnimation(.easeInOut(duration: 0.2)) { addOpen.toggle() }
            } label: {
                HStack(spacing: 13) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(Color.blue.opacity(0.12))
                            .frame(width: 30, height: 30)
                        Image(systemName: "person.badge.plus")
                            .font(.system(size: 15, weight: .medium))
                            .foregroundColor(.blue)
                    }

                    Text("Add players")
                        .font(.body)
                        .foregroundColor(.primary)

                    Spacer(minLength: 4)

                    Image(systemName: "chevron.down")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(Color(.tertiaryLabel))
                        .rotationEffect(.degrees(addOpen ? 180 : 0))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 13)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            // Expanded actions
            if addOpen {
                VStack(spacing: 8) {
                    AddPlayerActionButton(
                        icon: "person.badge.plus",
                        title: "New Player",
                        trailing: "Add one",
                        style: .primary
                    ) { showingAddPlayer = true }

                    AddPlayerActionButton(
                        icon: "list.bullet",
                        title: "Bulk Add",
                        trailing: "Paste a roster",
                        style: .secondary
                    ) { showingBulkAdd = true }

                    AddPlayerActionButton(
                        icon: "square.and.arrow.down",
                        title: "GameChanger",
                        trailing: "Import CSV",
                        style: .secondary
                    ) {
                        Analytics.signal("roster.import.started")
                        showingImportInstructions = true
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
        }
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .tourTip(Tour.players.currentTip as? PlayersAddTip, arrowEdge: .top,
                 enabled: horizontalSizeClass != .regular && isTourTabActive)
        .tourTip(Tour.players.currentTip as? PlayersImportTip, arrowEdge: .top,
                 enabled: horizontalSizeClass != .regular && isTourTabActive)
        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .navigationBarLeading) {
            EditButton()
                .opacity(isReadOnly ? 0 : 1)
                .disabled(isReadOnly)
        }
        ToolbarItem(placement: .navigationBarTrailing) {
            HStack(spacing: 16) {
                Button {
                    showingTips = true
                } label: {
                    Image(systemName: "info.circle")
                }
                // Account and app settings. iPad keeps its own gear in the
                // dashboard header, so this is iPhone only.
                if horizontalSizeClass != .regular {
                    Button {
                        showingSettings = true
                    } label: {
                        ProfileToolbarIcon(signedOut: account.isLoaded && !account.isSignedIn)
                    }
                    .accessibilityLabel(account.isSignedIn ? "Account and Settings" : "Settings, not signed in")
                }
            }
        }
    }

    // MARK: - Roster Import

    private func handleFileImporterResult(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard let url = urls.first else { return }
            let needsScope = url.startAccessingSecurityScopedResource()
            defer { if needsScope { url.stopAccessingSecurityScopedResource() } }
            do {
                let data = try Data(contentsOf: url)
                let filename = url.lastPathComponent
                switch RosterImporter.parse(data: data, filename: filename) {
                case .success(let players):
                    parsedImport = ParsedImport(filename: filename, players: players)
                case .failure(let err):
                    Analytics.signal("roster.import.failed", parameters: ["reason": "\(err)"])
                    importError = ImportErrorWrapper(message: err.errorDescription ?? "Unknown error.")
                }
            } catch {
                Analytics.signal("roster.import.failed", parameters: ["reason": "read_error"])
                importError = ImportErrorWrapper(message: "Couldn't read the file. Try again.")
            }
        case .failure:
            break
        }
    }

    private func commitImport(_ imported: [RosterImporter.ImportedPlayer]) {
        guard !imported.isEmpty else { return }
        let newPlayers = imported.map { entry -> Player in
            var player = Player(
                firstName: entry.firstName,
                lastName: entry.lastName,
                number: entry.jerseyNumber
            )
            // Apply rich data from .stlroster imports
            if let age = entry.leagueAge {
                player.leagueAge = age
            }
            if !entry.positionPreferences.isEmpty {
                var prefs: [FieldPosition: PositionPreferenceTier] = [:]
                for (posName, tierRaw) in entry.positionPreferences {
                    if let pos = FieldPosition.allCases.first(where: { $0.displayName == posName }),
                       let tier = PositionPreferenceTier(rawValue: tierRaw) {
                        prefs[pos] = tier
                    }
                }
                player.positionPreferences = prefs
            }
            return player
        }
        store.addPlayers(newPlayers)
        Analytics.signal("roster.import.completed", parameters: ["count": "\(newPlayers.count)"])

        let count = newPlayers.count
        let firstID = newPlayers.first?.id
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
            completionPrompt = CompletionPrompt(count: count, firstImportedPlayerID: firstID)
        }
    }
}

// MARK: - Team Card

private struct TeamCardView: View {
    @EnvironmentObject var store: LineupStore

    @Binding var isOpen: Bool
    let onSettings: () -> Void
    let onSwitch: () -> Void
    let onAddTeam: () -> Void

    private var team: Team? {
        store.teams.first(where: { $0.id == store.activeTeamID })
    }

    // Fair play pill: "Off" if all rules disabled, "Custom" if any rule differs
    // from the out-of-box defaults, "Default" otherwise.
    private var fairPlayLabel: String {
        guard let t = team else { return "Default" }
        let cfg = t.fairPlayConfig
        let allOff = !cfg.noConsecutiveBench
            && cfg.minimumFieldingInnings == 0
            && cfg.minimumInfieldInnings == 0
            && cfg.minimumOutfieldInnings == 0
        if allOff { return "Off" }
        let isDefault = cfg.noConsecutiveBench
            && cfg.minimumFieldingInnings == 4
            && cfg.minimumInfieldInnings == 1
            && cfg.minimumOutfieldInnings == 1
        return isDefault ? "Default" : "Custom"
    }

    // Pitching pill: Off when disabled. Default when enabled with unmodified LL preset.
    // Custom when enabled with any values changed, or a weekly cap added.
    private var pitchingLabel: String {
        guard let t = team else { return "Off" }
        let cfg = t.pitchingConfig
        guard cfg.rulesEnabled else { return "Off" }
        let preset: [PitchingAgeBracket: PitchingLimits] = [
            .u8:  PitchingLimits(dailyMax: 50, restDay1Min: 21, restDay2Min: 36),
            .u10: PitchingLimits(dailyMax: 75, restDay1Min: 21, restDay2Min: 36, restDay3Min: 51, restDay4Min: 66),
            .u12: PitchingLimits(dailyMax: 85, restDay1Min: 21, restDay2Min: 36, restDay3Min: 51, restDay4Min: 66),
            .u14: PitchingLimits(dailyMax: 95, restDay1Min: 21, restDay2Min: 36, restDay3Min: 51, restDay4Min: 66),
            .u16: PitchingLimits(dailyMax: 95, restDay1Min: 31, restDay2Min: 46, restDay3Min: 61, restDay4Min: 76)
        ]
        guard cfg.ageLimits.count == preset.count else { return "Custom" }
        for (bracket, limits) in preset {
            guard let stored = cfg.ageLimits[bracket],
                  stored.dailyMax == limits.dailyMax,
                  stored.restDay1Min == limits.restDay1Min,
                  stored.restDay2Min == limits.restDay2Min,
                  stored.restDay3Min == limits.restDay3Min,
                  stored.restDay4Min == limits.restDay4Min else { return "Custom" }
        }
        if cfg.weeklyLimitEnabled { return "Custom" }
        return "Default"
    }

    var body: some View {
        VStack(spacing: 0) {
            // Header row: swatch + name open team settings; divider; switch.
            // The whole name area is the button, so there's no second gear
            // to confuse with the app's Settings.
            HStack(spacing: 12) {
                Button(action: onSettings) {
                    HStack(spacing: 12) {
                        Circle()
                            .fill(store.teamColor)
                            .frame(width: 30, height: 30)
                            .overlay(
                                Circle().strokeBorder(Color.black.opacity(0.06), lineWidth: 1)
                            )

                        VStack(alignment: .leading, spacing: 1) {
                            Text(store.teamName.isEmpty ? "Unnamed Team" : store.teamName)
                                .font(.title3.weight(.bold))
                                .foregroundStyle(.primary)
                                .lineLimit(1)
                            Text("Team settings")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }

                        Spacer(minLength: 4)

                        Image(systemName: "chevron.right")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(Color(.tertiaryLabel))
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(store.teamName.isEmpty ? "Unnamed Team" : store.teamName), team settings")
                .accessibilityAddTraits(.isButton)

                Divider()
                    .frame(width: 0.5, height: 30)

                // Add Team when solo, Switch when multiple teams exist
                Button(action: store.teams.count > 1 ? onSwitch : onAddTeam) {
                    Text(store.teams.count > 1 ? "Switch" : "Add Team")
                        .font(.subheadline.weight(.medium))
                        .foregroundColor(.blue)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 16)
            .padding(.top, 16)
            .padding(.bottom, 12)

            Divider()

            // Team setup disclosure
            Button {
                withAnimation(.easeInOut(duration: 0.2)) { isOpen.toggle() }
            } label: {
                HStack(spacing: 6) {
                    Text("Team setup")
                        .font(.subheadline.weight(.medium))
                        .foregroundColor(.secondary)
                    Image(systemName: "chevron.down")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(Color(.tertiaryLabel))
                        .rotationEffect(.degrees(isOpen ? 180 : 0))
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            // Expanded pills
            if isOpen {
                FlowPills(spacing: 6) {
                    TeamInfoPill(
                        label: "\(store.activeTeam.gameInningCount) innings",
                        color: .blue
                    )
                    TeamInfoPill(
                        label: "Fair play: \(fairPlayLabel)",
                        color: fairPlayLabel == "Custom" ? .green : .secondary
                    )
                    TeamInfoPill(
                        label: "Pitching: \(pitchingLabel)",
                        color: pitchingLabel == "Off" ? .secondary : (pitchingLabel == "Custom" ? .orange : .secondary)
                    )
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
        }
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

// MARK: - Account prompt

/// The Players tab's nudge to make an account. Shown only while signed out;
/// closing it snoozes it for `snoozeDays`.
private struct AccountPromptCard: View {
    static let snoozeDays: Double = 30

    /// The session ended with the account's teams still here. They're in an
    /// account already, so a new one is the wrong thing to offer.
    let signingBackIn: Bool
    let onCreate: () -> Void
    let onSignIn: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "icloud.and.arrow.up")
                    .font(.system(size: 18, weight: .medium))
                    .foregroundStyle(.blue)
                    .frame(width: 36, height: 36)
                    .background(Color.blue.opacity(0.15), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 3) {
                    Text(signingBackIn ? "Sign back in to sync" : "Save your team to an account")
                        .font(.headline)
                    Text(signingBackIn
                         ? "You've been signed out. Your account's teams are still here, but changes won't sync until you sign in."
                         : "Back up your roster and game history, and plan lineups on iPhone, iPad and app.stackthelineup.com.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(.secondary)
                    .frame(width: 28, height: 28)
                    .background(Color(.tertiarySystemFill), in: Circle())
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
                    .onTapGesture(perform: onDismiss)
                    .accessibilityElement()
                    .accessibilityLabel("Not now")
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { onDismiss() }
                    .padding(.top, -8)
                    .padding(.trailing, -8)
            }

            HStack(spacing: 8) {
                Button(action: signingBackIn ? onSignIn : onCreate) {
                    Text(signingBackIn ? "Sign In" : "Create Account")
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 6)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)

                if !signingBackIn {
                    Button("Sign In", action: onSignIn)
                        .font(.subheadline)
                        .buttonStyle(.borderless)
                        .padding(.horizontal, 8)
                }
            }
            .padding(.leading, 48)
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

/// The toolbar's way into Settings and the account. A dot shows while signed out.
private struct ProfileToolbarIcon: View {
    let signedOut: Bool

    var body: some View {
        Image(systemName: "person.crop.circle")
            .overlay(alignment: .topTrailing) {
                if signedOut {
                    Circle()
                        .fill(Color.orange)
                        .frame(width: 8, height: 8)
                        .offset(x: 2, y: -1)
                }
            }
    }
}

// Small pill used inside TeamCardView
private struct TeamInfoPill: View {
    let label: String
    let color: Color

    // Orange pills use a darker text tone so they stay legible on a light fill.
    private var textColor: Color {
        if color == .secondary { return .secondary }
        if color == .orange { return Color(red: 0.78, green: 0.42, blue: 0.0) }
        return color
    }

    var body: some View {
        Text(label)
            .font(.caption.weight(.semibold))
            .foregroundColor(textColor)
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(
                color == .secondary
                    ? Color(.systemGray5)
                    : color.opacity(color == .green ? 0.15 : 0.12)
            )
            .clipShape(Capsule())
            .lineLimit(1)
            .fixedSize()
    }
}

// MARK: - Add Player Action Button

private struct AddPlayerActionButton: View {
    enum Style { case primary, secondary }

    let icon: String
    let title: String
    let trailing: String
    let style: Style
    let action: () -> Void

    private var background: Color {
        style == .primary ? .blue : Color(.systemGray5)
    }
    private var iconColor: Color {
        style == .primary ? .white : .blue
    }
    private var titleColor: Color {
        style == .primary ? .white : .primary
    }
    private var trailingColor: Color {
        style == .primary ? Color.white.opacity(0.75) : .secondary
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: icon)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundColor(iconColor)
                    .frame(width: 22)

                Text(title)
                    .font(.callout.weight(.semibold))
                    .foregroundColor(titleColor)

                Spacer(minLength: 8)

                Text(trailing)
                    .font(.footnote)
                    .foregroundColor(trailingColor)
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 11)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(background)
            .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Flow Layout (wrapping pills)

/// Wraps its subviews left-to-right, moving to a new line when the row is full.
private struct FlowPills: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var rowWidth: CGFloat = 0
        var rowHeight: CGFloat = 0
        var totalHeight: CGFloat = 0
        var totalWidth: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if rowWidth > 0, rowWidth + spacing + size.width > maxWidth {
                totalHeight += rowHeight + spacing
                totalWidth = max(totalWidth, rowWidth)
                rowWidth = size.width
                rowHeight = size.height
            } else {
                rowWidth += (rowWidth > 0 ? spacing : 0) + size.width
                rowHeight = max(rowHeight, size.height)
            }
        }
        totalHeight += rowHeight
        totalWidth = max(totalWidth, rowWidth)
        return CGSize(width: min(totalWidth, maxWidth), height: totalHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let maxWidth = bounds.width
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x > bounds.minX, x + size.width - bounds.minX > maxWidth {
                x = bounds.minX
                y += rowHeight + spacing
                rowHeight = 0
            }
            subview.place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

// MARK: - Team Switcher Sheet

private struct TeamSwitcherSheet: View {
    @EnvironmentObject var store: LineupStore
    @Environment(\.dismiss) var dismiss

    let onAddTeam: () -> Void

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(store.teams) { team in
                        Button {
                            store.switchTeam(to: team.id)
                            dismiss()
                        } label: {
                            HStack(spacing: 14) {
                                Circle()
                                    .fill(team.color)
                                    .frame(width: 32, height: 32)

                                VStack(alignment: .leading, spacing: 2) {
                                    Text(team.name.isEmpty ? "Unnamed Team" : team.name)
                                        .font(.body)
                                        .foregroundColor(.primary)
                                    Text("\(team.players.count) \(team.players.count == 1 ? "player" : "players")")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }

                                Spacer()

                                if team.id == store.activeTeamID {
                                    Image(systemName: "checkmark")
                                        .font(.body.bold())
                                        .foregroundColor(.blue)
                                }
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }

                Section {
                    Button {
                        onAddTeam()
                    } label: {
                        Label("Add Team", systemImage: "plus.circle.fill")
                            .foregroundColor(.blue)
                    }
                }
            }
            .navigationTitle("My Teams")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}

// MARK: - Team Form

enum TeamFormMode {
    case add
    case edit(UUID)
}

struct TeamFormView: View {
    @EnvironmentObject var store: LineupStore
    @EnvironmentObject var purchaseManager: PurchaseManager
    @Environment(\.dismiss) var dismiss

    let mode: TeamFormMode

    @State private var teamName: String = ""
    @State private var teamColor: Color = .blue
    @State private var gameInningCount: Int = 7
    @State private var coachName: String = ""
    @State private var showingDeleteConfirmation = false
    @State private var showingShortenConfirmation = false
    @State private var showingFairPlayRules = false
    @State private var showingPitchingRules = false
    @State private var pendingInningCount: Int = 7
    @State private var teamExportShareItem: TeamExportShareItem?
    @State private var showingTeamFilePicker = false
    @State private var pendingTeamImport: TeamImporter.ImportedTeam? = nil
    @State private var teamImportError: String? = nil
    @State private var showingSharedTeamsPaywall = false
    @State private var showingMoveConfirmation = false
    @State private var moveOutcome: MoveOutcome?
    @State private var savingName = false
    @State private var nameError: String?

    /// What the coach is told when a move to the account ends.
    private struct MoveOutcome: Identifiable {
        let id = UUID()
        let title: String
        let message: String
    }

    /// Trailing text on the Assistant Coaches row ("Not shared", "2 coaches").
    /// Nil until TeamSharingView has read the real state from CloudKit — the row
    /// simply shows no subtitle until then rather than guessing. TeamSharingView
    /// writes through this binding, so popping back from it never leaves a
    /// stale count behind.
    @State private var shareSummary: String? = nil

    private struct TeamExportShareItem: Identifiable {
        let id = UUID()
        let data: Data
        let filename: String
    }

    /// True when this team came from another coach rather than being owned here.
    private func isReceivedTeam(_ id: UUID) -> Bool {
        store.teams.first(where: { $0.id == id })?.isSharedParticipant ?? false
    }

    /// "Assistant Coaches" is the owner's framing. A coach who was invited isn't
    /// managing assistants — they are one.
    private func sharingRowTitle(_ id: UUID) -> String {
        isReceivedTeam(id) ? "Shared With You" : "Assistant Coaches"
    }

    private var assignedInningsInLineup: Int {
        guard isEditing, case .edit(let id) = mode,
              let team = store.teams.first(where: { $0.id == id }) else { return 0 }
        return team.lineup.innings.enumerated().reversed().first { _, inning in
            !inning.assignments.isEmpty
        }.map { $0.offset + 1 } ?? 0
    }

    /// A shared account team this coach doesn't own: its settings are the
    /// head coach's (Merge 4, decision 1).
    private var settingsLockedTo: String? {
        guard case .edit(let id) = mode, let a = store.access(for: id), !a.canChangeSettings else { return nil }
        return a.ownerDisplayName
    }

    /// Joined someone else's account team: leaving replaces deleting.
    private var isJoinedAccountTeam: Bool {
        guard case .edit(let id) = mode, let a = store.access(for: id) else { return false }
        return !a.isOwner
    }

    var isEditing: Bool {
        if case .edit = mode { return true }
        return false
    }

    var title: String {
        isEditing ? "Edit Team" : "New Team"
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        Text("Team Name")
                        Spacer()
                        TextField("e.g. Yankees", text: $teamName)
                            .multilineTextAlignment(.trailing)
                            .autocorrectionDisabled()
                    }
                    .disabled(settingsLockedTo != nil)

                    ColorPicker("Team Color", selection: $teamColor, supportsOpacity: false)
                        .disabled(settingsLockedTo != nil)

                    // Coach Name — used to attribute lineup finalization in shared teams.
                    // Pre-filled from the device name on first launch; editable here.
                    // On a joined account team it's the name this coach goes by
                    // there, and the one thing here they can change.
                    if isEditing {
                        HStack {
                            Text("Your Name")
                            Spacer()
                            TextField("Coach name", text: $coachName)
                                .multilineTextAlignment(.trailing)
                                .textInputAutocapitalization(.words)
                                .autocorrectionDisabled()
                        }
                    }
                } header: {
                    Text("Team Info")
                } footer: {
                    if isJoinedAccountTeam {
                        Text("The other coaches see your name on the team and on lineups you finalize.")
                    }
                }

                Section {
                    Picker("Game Length", selection: $gameInningCount) {
                        ForEach(3...9, id: \.self) { count in
                            Text("\(count) innings").tag(count)
                        }
                    }

                    // Fair Play Rules — only available when editing an existing team
                    if isEditing, case .edit(let id) = mode {
                        Button {
                            showingFairPlayRules = true
                        } label: {
                            HStack {
                                Text("Fair Play Rules")
                                    .foregroundColor(settingsLockedTo == nil ? .primary : .secondary)
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                        }
                        .sheet(isPresented: $showingFairPlayRules) {
                            FairPlayRulesView(teamID: id)
                        }

                        Button {
                            showingPitchingRules = true
                        } label: {
                            HStack {
                                Text("Pitching Rules")
                                    .foregroundColor(settingsLockedTo == nil ? .primary : .secondary)
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }
                        }
                        .sheet(isPresented: $showingPitchingRules) {
                            PitchingRulesView(teamID: id)
                        }
                    }
                } header: {
                    Text("Game Settings")
                } footer: {
                    if let owner = settingsLockedTo {
                        Text("Only \(owner) can change team settings.")
                    } else {
                        Text("Past archived games keep their original inning count.")
                    }
                }
                .disabled(settingsLockedTo != nil)

                // Account (Merge 1): signed in only. A received team isn't
                // the coach's to move, so it gets no row.
                if isEditing, case .edit(let id) = mode,
                   store.accountSync != nil, !isReceivedTeam(id) {
                    accountSection(id)
                }

                // Backup & Transfer — only in edit mode
                if isEditing, case .edit(let id) = mode {
                    Section {
                        Button {
                            exportTeamFile(id: id)
                        } label: {
                            HStack {
                                Label("Export Team File", systemImage: "square.and.arrow.up")
                                    .foregroundColor(.primary)
                                Spacer()
                            }
                        }

                        // Players only (moved here from the Players toolbar,
                        // where it sat beside the full team export).
                        if !(store.teams.first(where: { $0.id == id })?.players.isEmpty ?? true) {
                            Button {
                                exportRoster(id: id)
                            } label: {
                                HStack {
                                    Label("Export Roster Only", systemImage: "person.3")
                                        .foregroundColor(.primary)
                                    Spacer()
                                }
                            }
                        }

                        Button {
                            showingTeamFilePicker = true
                        } label: {
                            HStack {
                                Label("Import Team File", systemImage: "square.and.arrow.down")
                                    .foregroundColor(.primary)
                                Spacer()
                            }
                        }

                    } header: {
                        Text("Backup & Transfer")
                    } footer: {
                        Text("Export a .stlteam file to back the team up, or move it to another device. The roster file holds players only, to start another team.")
                    }

                    // Assistant Coaches — one row into TeamSharingView, which owns
                    // invite, participants, link access, and stop sharing.
                    //
                    // Deliberately not two rows. "Share Team" and "Manage Access"
                    // used to sit side by side here, both calling createShare(), and
                    // both gated on `ckRecordName != nil` — which only means the team
                    // reached iCloud, not that it was ever shared. Every synced team
                    // therefore read "Shared" and offered access management for a
                    // share that did not exist.
                    //
                    // Account teams aren't shared through CloudKit (Merge 1
                    // slice 5): co-coaching on the account comes later, so the
                    // row is replaced with a note rather than vanishing.
                    if store.accountTeamIDs.contains(id) {
                        accountSharingSection(id)
                    } else if !store.isCloudKitShareable(id) && !isReceivedTeam(id) {
                        Section {
                            Label("Assistant Coaches", systemImage: "person.2")
                                .foregroundColor(.secondary)
                        } header: {
                            Text("Sharing")
                        } footer: {
                            Text("Sharing with assistant coaches isn't available for teams in your account yet.")
                        }
                    } else {
                        Section {
                            // A received team is never paywalled here. Pro buys the
                            // ability to *share* a team; this row is the only place an
                            // invited coach can find out who invited them and what
                            // they're allowed to do, and locking that behind a
                            // purchase would withhold an answer about access the coach
                            // already has.
                            if purchaseManager.isPro || isReceivedTeam(id) {
                                NavigationLink {
                                    TeamSharingView(teamID: id, summary: $shareSummary)
                                } label: {
                                    HStack {
                                        Label(sharingRowTitle(id), systemImage: "person.2")
                                            .foregroundColor(.primary)
                                        Spacer()
                                        if let summary = shareSummary {
                                            Text(summary)
                                                .font(.caption)
                                                .foregroundColor(.secondary)
                                        }
                                    }
                                }
                                .tourTip(Tour.secondGame.currentTip as? ShareTeamTip, arrowEdge: .top)
                            } else {
                                Button {
                                    showingSharedTeamsPaywall = true
                                } label: {
                                    HStack {
                                        Label("Assistant Coaches", systemImage: "person.2")
                                            .foregroundColor(.primary)
                                        Spacer()
                                        Image(systemName: "lock.fill")
                                            .font(.caption)
                                            .foregroundColor(.secondary)
                                    }
                                }
                                .tourTip(Tour.secondGame.currentTip as? ShareTeamTip, arrowEdge: .top)
                            }
                        } header: {
                            Text("Sharing")
                        } footer: {
                            Text(isReceivedTeam(id)
                                 ? "This team was shared with you by another coach."
                                 : "Share your team with an assistant coach — they can build positions, you finalize.")
                        }
                    }
                }

                // Delete option — only in edit mode, only if more than 1 team exists
                if isEditing && store.teams.count > 1 {
                    Section {
                        Button(role: .destructive) {
                            showingDeleteConfirmation = true
                        } label: {
                            HStack {
                                Spacer()
                                if isJoinedAccountTeam {
                                    Label("Leave Team", systemImage: "rectangle.portrait.and.arrow.right")
                                } else {
                                    Label("Delete Team", systemImage: "trash")
                                }
                                Spacer()
                            }
                        }
                        // Anchor the dialog to the button itself, not the whole Form
                        .confirmationDialog(isJoinedAccountTeam ? "Leave Team?" : "Delete Team?",
                                            isPresented: $showingDeleteConfirmation, titleVisibility: .visible) {
                            Button(isJoinedAccountTeam ? "Leave Team" : "Delete Team", role: .destructive) {
                                if case .edit(let id) = mode {
                                    // For a joined team this leaves it (the sync calls
                                    // leave_team); the head coach's team is untouched.
                                    store.deleteTeam(id: id)
                                }
                                dismiss()
                            }
                            Button("Cancel", role: .cancel) {}
                        } message: {
                            if isJoinedAccountTeam {
                                Text("\"\(teamName)\" leaves this device and your account. The head coach can invite you again.")
                            } else {
                                Text("This will permanently delete \"\(teamName)\" and all its data.")
                            }
                        }
                    } footer: {
                        if isJoinedAccountTeam {
                            Text("You'll lose access on every device. The team, its players and history stay with the head coach.")
                        } else {
                            Text("Deleting a team removes all its players, lineup, and game history. This cannot be undone.")
                        }
                    }
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if savingName {
                        ProgressView()
                    } else {
                        Button("Save") { save() }
                            .disabled(teamName.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
            .confirmationDialog("Shorten game?", isPresented: $showingShortenConfirmation, titleVisibility: .visible) {
                Button("Shorten to \(pendingInningCount) Innings", role: .destructive) {
                    gameInningCount = pendingInningCount
                    commitSave()
                }
                Button("Cancel", role: .cancel) {
                    pendingInningCount = gameInningCount
                }
            } message: {
                Text("Your current lineup has positions assigned through inning \(assignedInningsInLineup). Shortening to \(pendingInningCount) innings will remove those assignments. Past archived games are not affected.")
            }
            .fileImporter(
                isPresented: $showingTeamFilePicker,
                allowedContentTypes: [.init(filenameExtension: "stlteam") ?? .data],
                allowsMultipleSelection: false
            ) { result in
                handleTeamFileImport(result)
            }
            .sheet(item: $teamExportShareItem) { item in
                ShareSheet(items: [item.data], filename: item.filename)
            }
            .sheet(item: $pendingTeamImport) { imported in
                TeamImportView(imported: imported) { _ in
                    dismiss()
                }
                .environmentObject(store)
                .environmentObject(purchaseManager)
            }
            .alert(item: $moveOutcome) { outcome in
                Alert(title: Text(outcome.title), message: Text(outcome.message),
                      dismissButton: .default(Text("OK")))
            }
            .alert("Couldn't Import Team", isPresented: .constant(teamImportError != nil)) {
                Button("OK") { teamImportError = nil }
            } message: {
                Text(teamImportError ?? "")
            }
            .alert("Couldn't Save Your Name", isPresented: .constant(nameError != nil)) {
                Button("OK") { nameError = nil }
            } message: {
                Text(nameError ?? "")
            }
            .fullScreenCover(isPresented: $showingSharedTeamsPaywall) {
                ProGate(source: "shared_teams", navTitle: "Shared Teams")
                    .environmentObject(purchaseManager)
            }
            .onAppear {
                if case .edit(let id) = mode,
                   let team = store.teams.first(where: { $0.id == id }) {
                    teamName = team.name
                    teamColor = team.color
                    gameInningCount = team.gameInningCount
                    // A joined team's coachName is the head coach's.
                    coachName = isJoinedAccountTeam ? (store.access(for: id)?.myName ?? "") : team.coachName
                }
            }
            .task {
                // Resolve the row's subtitle from CloudKit rather than inferring
                // it from ckRecordName. Only for Pro — a free coach can't share,
                // so there is nothing to look up and no reason to hit the network.
                guard case .edit(let id) = mode,
                      purchaseManager.isPro || isReceivedTeam(id),
                      let team = store.teams.first(where: { $0.id == id }) else { return }
                shareSummary = try? await CloudKitManager.shared.shareInfo(for: team).summary
            }
        }
    }

    private func save() {
        if isJoinedAccountTeam, case .edit(let id) = mode {
            saveMyName(teamID: id)
            return
        }
        if isEditing,
           case .edit(let id) = mode,
           let team = store.teams.first(where: { $0.id == id }),
           gameInningCount < team.gameInningCount,
           assignedInningsInLineup > gameInningCount {
            pendingInningCount = gameInningCount
            gameInningCount = team.gameInningCount
            showingShortenConfirmation = true
            return
        }
        commitSave()
    }

    /// On a joined team the rest is the head coach's, so Save sends only this
    /// coach's name. The sheet stays open if it can't be saved.
    private func saveMyName(teamID: UUID) {
        guard let name = AccountSharing.nameToSave(coachName, current: store.access(for: teamID)?.myName) else {
            dismiss()
            return
        }
        savingName = true
        Task {
            do {
                try await AccountSharing.setMyName(team: teamID, name: name)
                Analytics.signal("sharing.account.nameChanged")
                await store.syncAccountAndWait()
                dismiss()
            } catch {
                nameError = error.localizedDescription
            }
            savingName = false
        }
    }

    private func commitSave() {
        let trimmed = teamName.trimmingCharacters(in: .whitespaces)
        switch mode {
        case .add:
            store.addTeam(name: trimmed, color: teamColor, gameInningCount: gameInningCount)
        case .edit(let id):
            store.updateTeamDetails(
                id: id,
                name: trimmed,
                color: teamColor,
                coachName: coachName.trimmingCharacters(in: .whitespaces),
                gameInningCount: gameInningCount
            )
        }
        dismiss()
    }

    // MARK: - Account

    /// Assistant coaches on an account team (Merge 4). The head coach needs Pro
    /// to invite; a coach who joined always sees who shared it and can leave.
    @ViewBuilder
    private func accountSharingSection(_ id: UUID) -> some View {
        let access = store.access(for: id)
        Section {
            // An already-shared team stays manageable after the owner's Pro
            // lapses (decision 3): removing coaches and stopping sharing are free.
            if purchaseManager.isPro || access.map({ !$0.isOwner || $0.isShared }) ?? false {
                NavigationLink {
                    AccountSharingView(teamID: id)
                } label: {
                    HStack {
                        Label(access?.isOwner == false ? "Shared with You" : "Assistant Coaches", systemImage: "person.2")
                            .foregroundColor(.primary)
                        Spacer()
                        if let access, access.isOwner, access.isShared {
                            Text(access.coaches.count == 1 ? "1 coach" : "\(access.coaches.count) coaches")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                }
            } else {
                Button {
                    showingSharedTeamsPaywall = true
                } label: {
                    HStack {
                        Label("Assistant Coaches", systemImage: "person.2")
                            .foregroundColor(.primary)
                        Spacer()
                        Image(systemName: "lock.fill")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
            }
        } header: {
            Text("Sharing")
        }
    }

    @ViewBuilder
    private func accountSection(_ id: UUID) -> some View {
        Section {
            if store.accountTeamIDs.contains(id) && store.movingTeamID != id {
                Label("In Your Account", systemImage: "checkmark.icloud")
                    .foregroundColor(.primary)
            } else if store.isMovedElsewhere(id) {
                Label("Moved to an Account", systemImage: "icloud.and.arrow.up")
                    .foregroundColor(.secondary)
            } else if store.movingTeamID == id {
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Moving to Your Account…")
                        .foregroundColor(.secondary)
                }
            } else {
                // contentShape + onTapGesture: a plain Button as a Form row
                // can silently not fire.
                Label("Move to My Account", systemImage: "icloud.and.arrow.up")
                    .foregroundColor(store.movingTeamID == nil ? .accentColor : .secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                    .onTapGesture {
                        guard store.movingTeamID == nil else { return }
                        showingMoveConfirmation = true
                    }
                    .confirmationDialog("Move \"\(teamName)\" to Your Account?",
                                        isPresented: $showingMoveConfirmation,
                                        titleVisibility: .visible) {
                        Button("Move to My Account") { startMove(id) }
                        Button("Cancel", role: .cancel) {}
                    } message: {
                        Text("Your players, lineups, and game history are copied to your account and checked before anything changes. A backup stays on this device. If the move can't be confirmed, your team stays where it is.")
                    }
            }
        } header: {
            Text("Account")
        } footer: {
            Text(store.access(for: id).map { !$0.isOwner } == true
                 ? "\(store.access(for: id)!.ownerDisplayName) shared this team with your account. It stays in theirs."
                 : store.accountTeamIDs.contains(id) && store.movingTeamID != id
                 ? "This team is saved to your Stack the Lineup account."
                 : store.isMovedElsewhere(id)
                 ? "This team was moved to an account on another device. This copy is read-only."
                 : "Save this team to your Stack the Lineup account so it's there wherever you sign in.")
        }
    }

    private func startMove(_ id: UUID) {
        Task {
            let result = await store.moveTeamToAccount(id)
            switch result {
            case .moved:
                moveOutcome = MoveOutcome(title: "Team Moved",
                                          message: "\"\(teamName)\" is now saved to your account.")
            case .blocked(let block):
                moveOutcome = MoveOutcome(title: "Can't Move This Team", message: block.message)
            case .failed(let message):
                moveOutcome = MoveOutcome(title: "Team Not Moved", message: message)
            }
        }
    }

    // MARK: - Backup & Transfer

    private func exportTeamFile(id: UUID) {
        guard let team = store.teams.first(where: { $0.id == id }),
              let data = TeamExporter.export(team: team) else { return }
        let filename = TeamExporter.filename(teamName: team.name)
        teamExportShareItem = TeamExportShareItem(data: data, filename: filename)
        Analytics.signal("team.exported", parameters: [
            "player_count": "\(team.players.count)",
            "game_count": "\(team.gameLogs.count)"
        ])
    }

    private func exportRoster(id: UUID) {
        guard let team = store.teams.first(where: { $0.id == id }),
              let data = RosterExporter.export(players: team.players, teamName: team.name) else { return }
        let filename = RosterExporter.filename(teamName: team.name)
        teamExportShareItem = TeamExportShareItem(data: data, filename: filename)
        Analytics.signal("roster.export.completed", parameters: [
            "playerCount": "\(team.players.count)"
        ])
    }

    private func handleTeamFileImport(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard let url = urls.first else { return }
            let needsScope = url.startAccessingSecurityScopedResource()
            defer { if needsScope { url.stopAccessingSecurityScopedResource() } }
            do {
                let data = try Data(contentsOf: url)
                switch TeamImporter.parse(data: data) {
                case .success(let imported):
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                        pendingTeamImport = imported
                    }
                case .failure(let err):
                    Analytics.signal("team.import.failed", parameters: ["reason": "\(err)"])
                    teamImportError = err.errorDescription ?? "Unknown error."
                }
            } catch {
                Analytics.signal("team.import.failed", parameters: ["reason": "read_error"])
                teamImportError = "Couldn't read the file. Try again."
            }
        case .failure:
            break
        }
    }
}

// MARK: - Player Form

enum PlayerFormMode {
    case add
    case edit(Player)
}

struct PlayerFormView: View {
    @EnvironmentObject var store: LineupStore
    @EnvironmentObject var purchaseManager: PurchaseManager
    @Environment(\.dismiss) var dismiss

    let mode: PlayerFormMode

    /// Scrolls straight to Position Preferences on appear instead of opening at
    /// the top of the form. Set by the deep-link / Spotlight / App Intent route,
    /// where the coach asked for a specific player's preferences — landing them
    /// on the name fields would make them scroll for what they asked for.
    var focusPositionPreferences: Bool = false

    /// Scroll anchor for the preferences section.
    private static let preferencesAnchor = "positionPreferences"

    @State private var firstName = ""
    @State private var lastName = ""
    @State private var number = ""
    @State private var leagueAge: Int? = nil
    @State private var positionPreferences: [FieldPosition: PositionPreferenceTier] = [:]
    @State private var showingValidationError = false
    @State private var validationMessage = ""
    @State private var showingPaywall = false

    /// Whether the Position Preferences list is expanded. Collapsed by default so
    /// the form stays short (room for future sections without scrolling); a deep
    /// link straight into preferences opens it — see the focus onAppear below.
    @State private var preferencesExpanded = false

    @State private var hittingArchetype = HittingArchetype()
    /// Whether the Hitting Archetype axes are expanded. Collapsed by default, same
    /// as Position Preferences.
    @State private var archetypeExpanded = false

    var title: String {
        switch mode {
        case .add: return "Add Player"
        case .edit: return "Edit Player"
        }
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
            Form {
                // MARK: Player Info
                Section("Player Info") {
                    TextField("First Name", text: $firstName)
                        .textContentType(.givenName)
                        .autocorrectionDisabled()

                    TextField("Last Name", text: $lastName)
                        .textContentType(.familyName)
                        .autocorrectionDisabled()

                    TextField("Jersey Number", text: $number)
                        .keyboardType(.numberPad)

                    LeagueAgeField(leagueAge: $leagueAge)
                }

                // MARK: Position Preferences
                Group {
                    if purchaseManager.isPro {
                        positionPreferencesSection
                    } else if purchaseManager.showsLockedUI {
                        // A routed non-Pro coach lands on the locked section.
                        // That's the intended outcome: Spotlight is a free
                        // discovery surface and this is the natural upsell.
                        // Gated on `showsLockedUI` so a Pro coach never sees
                        // the lock during the launch window; neither section
                        // renders for the moment the entitlement is unknown.
                        lockedPreferencesSection
                    }
                }
                .id(Self.preferencesAnchor)
                .tourTip(Tour.players.currentTip as? PlayersPreferencesTip, arrowEdge: .top)

                // MARK: Hitting Archetype
                Group {
                    if purchaseManager.isPro {
                        hittingArchetypeSection
                    } else if purchaseManager.showsLockedUI {
                        lockedArchetypeSection
                    }
                }
            }
            .onAppear {
                guard focusPositionPreferences else { return }
                // A coach who asked for a specific player's preferences lands with
                // the list already open, not on a collapsed header.
                preferencesExpanded = true
                // Deferred a beat: scrolling during the sheet's presentation
                // transition is dropped, so the form would open at the top.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                    withAnimation { proxy.scrollTo(Self.preferencesAnchor, anchor: .top) }
                }
            }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(firstName.trimmingCharacters(in: .whitespaces).isEmpty ||
                                  lastName.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .alert("Invalid Entry", isPresented: $showingValidationError) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(validationMessage)
            }
            .fullScreenCover(isPresented: $showingPaywall) {
                ProGate(source: "player_preferences", navTitle: "Position Preferences") {
                    PreferencesPreviewView()
                }
                .environmentObject(purchaseManager)
            }
            .onAppear {
                if case .edit(let player) = mode {
                    firstName = player.firstName
                    lastName = player.lastName
                    number = player.number
                    leagueAge = player.leagueAge
                    positionPreferences = player.positionPreferences
                    hittingArchetype = player.hittingArchetype ?? HittingArchetype()
                }
            }
        }
    }

    // MARK: - Position Preferences Section (Pro)

    // Only positions currently enabled under this team's Fair Play rules.
    // Mirrors activeFieldPositions(config:) usage in DefensiveGridView and
    // PositionSummaryView so preferences never show a position that can't
    // actually be assigned (e.g. LCF/RCF when outfielderCount == 3, or
    // Pitcher/Catcher when disabled).
    private var availablePositions: [FieldPosition] {
        store.lineup.activeFieldPositions(config: store.fairPlayConfig)
            .filter { $0.isInfield || $0.isOutfield }
    }

    private var positionPreferencesSection: some View {
        Section {
            // Tappable disclosure header. Using contentShape + onTapGesture rather
            // than a Button: a plain Button as a Form row can silently not fire.
            preferencesDisclosureHeader
                .contentShape(Rectangle())
                .onTapGesture {
                    withAnimation(.easeInOut(duration: 0.22)) {
                        preferencesExpanded.toggle()
                    }
                }

            if preferencesExpanded {
                ForEach(availablePositions, id: \.self) { position in
                    preferenceRow(for: position)
                }
            }
        } footer: {
            if preferencesExpanded {
                Text("AutoFill will prioritize Strength and Capable positions. Emergency is used as a last resort. Never positions are never assigned.")
            }
        }
    }

    // Card header: bold title on the left; when collapsed, a "N set" count and the
    // Plays/Avoid summary so a coach sees what's tagged without expanding.
    private var preferencesDisclosureHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text("Position Preferences")
                    .font(.body.weight(.semibold))
                Spacer()
                if !preferencesExpanded && !positionPreferences.isEmpty {
                    Text("\(positionPreferences.count) set")
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                }
                Image(systemName: "chevron.down")
                    .font(.footnote.weight(.semibold))
                    .foregroundColor(Color(.tertiaryLabel))
                    .rotationEffect(.degrees(preferencesExpanded ? 180 : 0))
            }

            if !preferencesExpanded {
                collapsedPreferencesSummary
            }
        }
        .padding(.vertical, 2)
    }

    // Tier pill colors — mirror PlayerRosterRow so the collapsed summary here reads
    // identically to a player's row in the roster list.
    private let summaryGreen  = Color(red: 0.13, green: 0.63, blue: 0.24)
    private let summaryBlue   = Color.blue
    private let summaryRed    = Color(red: 0.81, green: 0.23, blue: 0.20)
    private let summaryOrange = Color(red: 0.78, green: 0.42, blue: 0.0)

    // Sorted, comma-joined position abbreviations for a tier, from the working
    // dictionary. Empty string when none carry that tier.
    private func preferencePositions(_ tier: PositionPreferenceTier) -> String {
        positionPreferences
            .filter { $0.value == tier }
            .map { $0.key.rawValue }
            .sorted()
            .joined(separator: ", ")
    }

    @ViewBuilder
    private var collapsedPreferencesSummary: some View {
        if positionPreferences.isEmpty {
            Text("No preferences set")
                .font(.caption)
                .foregroundColor(.secondary)
                .opacity(0.7)
        } else {
            let emergency = preferencePositions(.emergency)
            HStack(alignment: .top, spacing: 18) {
                summaryColumn(caption: "Plays", pills: [
                    (preferencePositions(.strength), summaryGreen, summaryGreen.opacity(0.15)),
                    (preferencePositions(.capable),  summaryBlue,  summaryBlue.opacity(0.12))
                ])
                summaryColumn(caption: "Avoid", pills: [
                    (preferencePositions(.never), summaryRed, summaryRed.opacity(0.12)),
                    (emergency.isEmpty ? "" : "\(emergency)*", summaryOrange, summaryOrange.opacity(0.15))
                ])
            }
        }
    }

    // One PLAYS/AVOID column: uppercase caption over stacked pills. Skips the whole
    // column when it has no pills, and skips empty pills within it.
    @ViewBuilder
    private func summaryColumn(caption: String, pills: [(String, Color, Color)]) -> some View {
        let visible = pills.filter { !$0.0.isEmpty }
        if !visible.isEmpty {
            VStack(alignment: .leading, spacing: 5) {
                Text(caption.uppercased())
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(Color(.tertiaryLabel))
                    .kerning(0.4)
                ForEach(visible, id: \.0) { label, fg, bg in
                    Text(label)
                        .font(.caption.weight(.semibold))
                        .foregroundColor(fg)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(bg)
                        .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func preferenceRow(for position: FieldPosition) -> some View {
        HStack {
            Text(position.displayName)
            Spacer()
            Menu {
                Button {
                    positionPreferences.removeValue(forKey: position)
                } label: {
                    HStack {
                        Text("—  No Preference")
                        if positionPreferences[position] == nil {
                            Image(systemName: "checkmark")
                        }
                    }
                }

                Divider()

                ForEach(PositionPreferenceTier.allCases, id: \.self) { tier in
                    Button {
                        positionPreferences[position] = tier
                    } label: {
                        HStack {
                            Text(tier.displayName)
                            if positionPreferences[position] == tier {
                                Image(systemName: "checkmark")
                            }
                        }
                    }
                }
            } label: {
                tierBadge(for: positionPreferences[position])
                    .transaction { $0.animation = nil }
            }
        }
        .padding(.vertical, 2)
    }

    @ViewBuilder
    private func tierBadge(for tier: PositionPreferenceTier?) -> some View {
        // Fixed-width container sized to the widest label ("Secondary") so SwiftUI
        // never recalculates the badge width after menu selection.
        HStack(spacing: 4) {
            ZStack {
                // Invisible sizing ghost — always present, always full width
                Text("Emergency")
                    .font(.caption.bold())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .hidden()

                if let tier {
                    Text(tier.displayName)
                        .font(.caption.bold())
                        .foregroundColor(.white)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(tier.color, in: Capsule())
                } else {
                    Text("—")
                        .font(.caption.bold())
                        .foregroundColor(.secondary)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color(.systemGray5), in: Capsule())
                }
            }
            Image(systemName: "chevron.down")
                .font(.system(size: 9, weight: .semibold))
                .foregroundColor(.secondary)
        }
    }

    // MARK: - Locked Section (non-Pro)

    private var lockedPreferencesSection: some View {
        Section {
            Button {
                showingPaywall = true
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "lock.fill")
                        .foregroundColor(.secondary)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Position Preferences")
                            .font(.body)
                            .foregroundColor(.primary)
                        Text("Tag Strength, Capable, Emergency, and Never positions per player. Requires Pro.")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.vertical, 4)
            }
        }
    }

    // MARK: - Hitting Archetype Section (Pro)

    private var hittingArchetypeSection: some View {
        Section {
            archetypeDisclosureHeader
                .contentShape(Rectangle())
                .onTapGesture {
                    withAnimation(.easeInOut(duration: 0.22)) {
                        archetypeExpanded.toggle()
                    }
                }

            if archetypeExpanded {
                archetypeRow(title: "Hitting", selection: $hittingArchetype.hitting)
                archetypeRow(title: "Speed",   selection: $hittingArchetype.speed)
                archetypeRow(title: "OBP",     selection: $hittingArchetype.onBase)
            }
        } footer: {
            if archetypeExpanded {
                Text("Describe each player's hitting style, speed, and OBP.")
            }
        }
    }

    // Card header: bold title; when collapsed, a compact summary of the set axes so
    // a coach sees the archetype at a glance (mirrors the Position Preferences header).
    private var archetypeDisclosureHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text("Hitting Archetype")
                    .font(.body.weight(.semibold))
                Spacer()
                Image(systemName: "chevron.down")
                    .font(.footnote.weight(.semibold))
                    .foregroundColor(Color(.tertiaryLabel))
                    .rotationEffect(.degrees(archetypeExpanded ? 180 : 0))
            }

            if !archetypeExpanded {
                collapsedArchetypeSummary
            }
        }
        .padding(.vertical, 2)
    }

    @ViewBuilder
    private var collapsedArchetypeSummary: some View {
        if hittingArchetype.isEmpty {
            Text("No archetype set")
                .font(.caption)
                .foregroundColor(.secondary)
                .opacity(0.7)
        } else {
            HStack(alignment: .top, spacing: 22) {
                archetypeSummaryColumn(caption: "Hitting", value: hittingArchetype.hitting?.displayName)
                archetypeSummaryColumn(caption: "Speed",   value: hittingArchetype.speed?.displayName)
                archetypeSummaryColumn(caption: "OBP",     value: hittingArchetype.onBase?.displayName)
            }
        }
    }

    // One axis column in the collapsed summary: uppercase caption over the value
    // pill. Skips the column entirely when that axis isn't tagged.
    @ViewBuilder
    private func archetypeSummaryColumn(caption: String, value: String?) -> some View {
        if let value {
            VStack(alignment: .leading, spacing: 5) {
                Text(caption.uppercased())
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(Color(.tertiaryLabel))
                    .kerning(0.4)
                Text(value)
                    .font(.caption.weight(.semibold))
                    .foregroundColor(.primary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Color(.systemGray5))
                    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
            }
        }
    }

    // One expanded axis row: title on the left, a menu badge on the right listing
    // the axis's cases plus "No Preference". Generic over the three archetype
    // enums so all three rows share one implementation (mirrors preferenceRow).
    @ViewBuilder
    private func archetypeRow<T: CaseIterable & RawRepresentable & Hashable>(
        title: String,
        selection: Binding<T?>
    ) -> some View where T.RawValue == String {
        HStack {
            Text(title)
            Spacer()
            Menu {
                Button {
                    selection.wrappedValue = nil
                } label: {
                    HStack {
                        Text("—  No Preference")
                        if selection.wrappedValue == nil {
                            Image(systemName: "checkmark")
                        }
                    }
                }

                Divider()

                ForEach(Array(T.allCases), id: \.self) { option in
                    Button {
                        selection.wrappedValue = option
                    } label: {
                        HStack {
                            Text(option.rawValue)
                            if selection.wrappedValue == option {
                                Image(systemName: "checkmark")
                            }
                        }
                    }
                }
            } label: {
                archetypeBadge(text: selection.wrappedValue?.rawValue)
                    .transaction { $0.animation = nil }
            }
        }
        .padding(.vertical, 2)
    }

    @ViewBuilder
    private func archetypeBadge(text: String?) -> some View {
        HStack(spacing: 4) {
            ZStack {
                // Invisible sizing ghost — sized to the widest archetype value so the
                // badge's footprint is constant. Without it the capsule resizes on
                // selection and that reflow fights the menu's dismiss animation,
                // producing a visible lag/jank (mirrors tierBadge's ghost).
                Text("Singles")
                    .font(.caption.bold())
                    .padding(.horizontal, 10)
                    .padding(.vertical, 3)
                    .hidden()

                Text(text ?? "—")
                    .font(.caption.bold())
                    .foregroundColor(text == nil ? .secondary : .primary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 3)
                    .background(Color(.systemGray5), in: Capsule())
            }
            Image(systemName: "chevron.down")
                .font(.system(size: 9, weight: .semibold))
                .foregroundColor(.secondary)
        }
    }

    // MARK: - Locked Archetype Section (non-Pro)

    private var lockedArchetypeSection: some View {
        Section {
            Button {
                showingPaywall = true
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "lock.fill")
                        .foregroundColor(.secondary)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Hitting Archetype")
                            .font(.body)
                            .foregroundColor(.primary)
                        Text("Tag each hitter's power, speed, and on-base profile. Requires Pro.")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.vertical, 4)
            }
        }
    }

    // MARK: - Save

    private func save() {
        let trimmedFirst = firstName.trimmingCharacters(in: .whitespaces)
        let trimmedLast = lastName.trimmingCharacters(in: .whitespaces)
        let trimmedNumber = number.trimmingCharacters(in: .whitespaces)

        if !trimmedNumber.isEmpty {
            let existingNumberId: UUID? = {
                if case .edit(let player) = mode { return player.id }
                return nil
            }()
            if store.players.contains(where: { $0.number == trimmedNumber && $0.id != existingNumberId }) {
                validationMessage = "Jersey #\(trimmedNumber) is already taken by another player."
                showingValidationError = true
                return
            }
        }

        // Analytics: fire if any preference was explicitly set
        if purchaseManager.isPro && !positionPreferences.isEmpty {
            let strengthCount = positionPreferences.values.filter { $0 == .strength }.count
            let neverCount = positionPreferences.values.filter { $0 == .never }.count
            Analytics.signal("player.preferences.set", parameters: [
                "strengthCount": "\(strengthCount)",
                "neverCount": "\(neverCount)"
            ])
        }

        // Analytics: fire if any archetype axis was tagged
        if purchaseManager.isPro && !hittingArchetype.isEmpty {
            Analytics.signal("player.archetype.set", parameters: [
                "hitting": hittingArchetype.hitting?.rawValue ?? "none",
                "speed": hittingArchetype.speed?.rawValue ?? "none",
                "obp": hittingArchetype.onBase?.rawValue ?? "none"
            ])
        }

        // Pro-only fields collapse to nil/empty for a non-Pro coach on add, and are
        // left exactly as they were for an edit (never wiped by a lapsed coach).
        let archetypeToSave: HittingArchetype? = hittingArchetype.isEmpty ? nil : hittingArchetype

        switch mode {
        case .add:
            var player = Player(firstName: trimmedFirst, lastName: trimmedLast, number: trimmedNumber)
            player.leagueAge = leagueAge
            player.positionPreferences = purchaseManager.isPro ? positionPreferences : [:]
            player.hittingArchetype = purchaseManager.isPro ? archetypeToSave : nil
            store.addPlayer(player)
        case .edit(let existing):
            var updated = existing
            updated.firstName = trimmedFirst
            updated.lastName = trimmedLast
            updated.number = trimmedNumber
            updated.leagueAge = leagueAge
            updated.positionPreferences = purchaseManager.isPro ? positionPreferences : existing.positionPreferences
            updated.hittingArchetype = purchaseManager.isPro ? archetypeToSave : existing.hittingArchetype
            store.updatePlayer(updated)
        }
        dismiss()
    }
}

// MARK: - Player Roster Row

struct PlayerRosterRow: View {
    let player: Player
    var isReadOnly: Bool = false
    let onEdit: () -> Void

    // Avatar background color — red if any Never, green if any Strength,
    // amber if Emergency/Capable only, blue if no preferences.
    private var avatarColor: Color {
        let prefs = player.positionPreferences.values
        if prefs.contains(.never)     { return Color(red: 0.99, green: 0.92, blue: 0.92) }
        if prefs.contains(.strength)  { return Color(red: 0.92, green: 0.95, blue: 0.87) }
        if prefs.contains(.emergency) { return Color(red: 0.98, green: 0.93, blue: 0.85) }
        return Color(.systemGray5)
    }

    private var avatarTextColor: Color {
        let prefs = player.positionPreferences.values
        if prefs.contains(.never)     { return Color(red: 0.64, green: 0.18, blue: 0.18) }
        if prefs.contains(.strength)  { return Color(red: 0.23, green: 0.43, blue: 0.07) }
        if prefs.contains(.emergency) { return Color(red: 0.52, green: 0.31, blue: 0.04) }
        return Color.secondary
    }

    private var initials: String {
        let first = player.firstName.first.map(String.init) ?? ""
        let last  = player.lastName.first.map(String.init) ?? ""
        return first + last
    }

    // Position abbreviations for a tier, sorted (e.g. ["1B", "C"]).
    private func positionList(for tier: PositionPreferenceTier) -> [String] {
        player.positionPreferences
            .filter { $0.value == tier }
            .map { $0.key.rawValue }
            .sorted()
    }

    private var hasPositions: Bool { !player.positionPreferences.isEmpty }

    // Compact "1B, C +2 · avoid 3B*" summary for the positions tag. Strength then
    // Capable make up "plays"; Never then Emergency (marked *) make up "avoid".
    // Each side truncates with a "+N" overflow so the tag stays one line.
    private var positionsSummary: String {
        let plays = positionList(for: .strength) + positionList(for: .capable)
        let avoid = positionList(for: .never) + positionList(for: .emergency).map { "\($0)*" }
        var parts: [String] = []
        if !plays.isEmpty { parts.append(joinTruncated(plays, keep: 2)) }
        if !avoid.isEmpty { parts.append("avoid " + joinTruncated(avoid, keep: 1)) }
        return parts.joined(separator: " · ")
    }

    // Set archetype axes as "Power · Fast · High" (only the axes that are tagged).
    private var archetypeSummary: String {
        guard let archetype = player.hittingArchetype else { return "" }
        var vals: [String] = []
        if let hitting = archetype.hitting { vals.append(hitting.displayName) }
        if let speed = archetype.speed     { vals.append(speed.displayName) }
        if let onBase = archetype.onBase   { vals.append(onBase.displayName) }
        return vals.joined(separator: " · ")
    }

    private var hasArchetype: Bool { !archetypeSummary.isEmpty }

    private func joinTruncated(_ items: [String], keep: Int) -> String {
        guard items.count > keep else { return items.joined(separator: ", ") }
        return items.prefix(keep).joined(separator: ", ") + " +\(items.count - keep)"
    }

    // Tag tints — positions reuse the Strength green; archetype stays neutral (the
    // axes carry no good/bad meaning), matching the Edit Player archetype badge.
    private let posTagFg = Color(red: 0.13, green: 0.63, blue: 0.24)   // ~#22A03D
    private var posTagBg: Color { posTagFg.opacity(0.15) }
    private let archTagFg = Color(red: 0.29, green: 0.28, blue: 0.34)  // ~#4A4757

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            // Initials avatar
            ZStack {
                Circle()
                    .fill(avatarColor)
                Text(initials)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(avatarTextColor)
            }
            .frame(width: 40, height: 40)

            // Name + jersey + compact preference / archetype tag line
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 7) {
                    Text(player.displayName)
                        .font(.body)
                        .lineLimit(1)
                    if !player.number.isEmpty {
                        Text("#\(player.number)")
                            .font(.caption.weight(.medium))
                            .foregroundColor(.secondary)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(Color(.systemGray5))
                            .clipShape(RoundedRectangle(cornerRadius: 4))
                    }
                }

                if hasPositions || hasArchetype {
                    ChipFlowLayout(spacing: 6) {
                        if hasPositions {
                            tagView(systemImage: "diamond.fill", text: positionsSummary,
                                    fg: posTagFg, bg: posTagBg)
                        }
                        if hasArchetype {
                            tagView(systemImage: "figure.baseball", text: archetypeSummary,
                                    fg: archTagFg, bg: Color(.systemGray5))
                        }
                    }
                } else {
                    Text("Not set")
                        .font(.caption)
                        .foregroundColor(.secondary)
                        .opacity(0.7)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            if !isReadOnly {
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(Color(.tertiaryLabel))
                    .padding(.top, 4)
            }
        }
        .padding(.vertical, 6)
        .contentShape(Rectangle())
        .onTapGesture {
            if !isReadOnly { onEdit() }
        }
    }

    // One tag: a small SF Symbol + summary text in a tinted capsule.
    private func tagView(systemImage: String, text: String, fg: Color, bg: Color) -> some View {
        HStack(spacing: 4) {
            Image(systemName: systemImage)
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(fg)
            Text(text)
                .font(.caption.weight(.semibold))
                .foregroundColor(fg)
                .lineLimit(1)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(bg)
        .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
    }
}

// MARK: - League Age Field

/// Stepper-based integer input for league age.
/// Shows "—" when nil, increments/decrements between 4 and 19.
struct LeagueAgeField: View {
    @Binding var leagueAge: Int?

    private let minAge = 4
    private let maxAge = 19

    var body: some View {
        HStack {
            Text("League Age")
            Spacer()
            if let age = leagueAge {
                HStack(spacing: 12) {
                    Button {
                        if age > minAge {
                            leagueAge = age - 1
                        } else {
                            leagueAge = nil
                        }
                    } label: {
                        Image(systemName: "minus.circle.fill")
                            .foregroundColor(age > minAge ? .blue : .secondary)
                            .font(.title3)
                    }
                    .buttonStyle(.plain)

                    Text("\(age)")
                        .font(.body.monospacedDigit())
                        .frame(minWidth: 24, alignment: .center)

                    Button {
                        if age < maxAge { leagueAge = age + 1 }
                    } label: {
                        Image(systemName: "plus.circle.fill")
                            .foregroundColor(age < maxAge ? .blue : .secondary)
                            .font(.title3)
                    }
                    .buttonStyle(.plain)
                }
            } else {
                HStack(spacing: 12) {
                    Image(systemName: "minus.circle.fill")
                        .foregroundColor(.secondary)
                        .font(.title3)

                    Text("—")
                        .font(.body)
                        .foregroundColor(.secondary)
                        .frame(minWidth: 24, alignment: .center)

                    Button {
                        leagueAge = minAge
                    } label: {
                        Image(systemName: "plus.circle.fill")
                            .foregroundColor(.blue)
                            .font(.title3)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.vertical, 2)
    }
}
