import SwiftUI
import TipKit
import MessageUI
import UserNotifications

// MARK: - Opening Settings

/// Opens Settings from anywhere in a window. ContentView owns the sheet, above
/// the iPhone, iPad and Duo layouts, so folding a Duo or narrowing an iPad
/// window doesn't close it. One per window: two iPad windows don't share it.
@Observable
final class SettingsPresenter {
    struct Request: Identifiable {
        let id = UUID()
        let path: [SettingsRoute]
        /// iPhone Duo's inner display, where it covers both halves.
        let fullScreen: Bool
    }

    var request: Request?

    func show(_ path: [SettingsRoute] = [], fullScreen: Bool = false) {
        request = Request(path: path, fullScreen: fullScreen)
    }

    nonisolated deinit {}
}

private struct SettingsSheet: ViewModifier {
    let presenter: SettingsPresenter

    func body(content: Content) -> some View {
        // Read here, not inside the bindings: SwiftUI only watches what body reads.
        let request = presenter.request
        content
            .sheet(item: binding(request.flatMap { $0.fullScreen ? nil : $0 })) {
                SettingsView(path: $0.path).presentationSizing(SettingsSheetSize())
            }
            .fullScreenCover(item: binding(request.flatMap { $0.fullScreen ? $0 : nil })) {
                SettingsView(path: $0.path)
            }
    }

    private func binding(_ request: SettingsPresenter.Request?) -> Binding<SettingsPresenter.Request?> {
        Binding(get: { request }, set: { if $0 == nil { presenter.request = nil } })
    }
}

extension View {
    func settingsSheet(_ presenter: SettingsPresenter) -> some View {
        modifier(SettingsSheet(presenter: presenter))
    }
}

/// Room for the list and a page side by side on iPad. iOS makes it smaller to
/// fit, and ignores it on iPhone.
private struct SettingsSheetSize: PresentationSizing {
    func proposedSize(for root: PresentationSizingRoot, context: PresentationSizingContext) -> ProposedViewSize {
        ProposedViewSize(width: 1040, height: 770)
    }
}

// MARK: - Where Settings can go

enum SettingsRoute: Hashable {
    case account, signIn, addTeam, tour, support
    case team(UUID), teamInfo(UUID), gameFormat(UUID), fairPlay(UUID), pitching(UUID), coaches(UUID), backup(UUID)

    var teamID: UUID? {
        switch self {
        case .account, .signIn, .addTeam, .tour, .support: return nil
        case .team(let id), .teamInfo(let id), .gameFormat(let id), .fairPlay(let id),
             .pitching(let id), .coaches(let id), .backup(let id): return id
        }
    }
}

/// Everything in one place: you, your teams, the app, and help. `path` starts
/// it on a page, with this list one step back.
///
/// With room for both, the list stays on the left and the page opens beside it:
/// that's iPad, and the two sides of the fold on iPhone Duo. In anything
/// narrower it's the iPhone's one column. `path` is the same either way, so
/// folding or resizing keeps the coach on the page they were on.
struct SettingsView: View {
    @EnvironmentObject var store: LineupStore
    @EnvironmentObject var purchaseManager: PurchaseManager
    @EnvironmentObject private var account: AccountManager
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dismiss) var dismiss
    @State private var showingQuickTips = false
    @State private var showingSiriShortcuts = false
    @State private var showingPaywall = false
    @State private var showingSeedConfirmation = false
    @State private var showingSeedDoneAlert = false
    @State private var seedSucceeded = false
    @State private var seedTeamName = "Test Team"
    /// The name actually used, so the result alert names the right team.
    @State private var seededTeamName = "Test Team"
    @State private var showingResetTipsConfirmation = false
    @State private var showingResetTipsDoneAlert = false
    @State private var showingTourRestartedAlert = false

    // Version-line tap counter for the debug data seeder. See versionLine.
    @State private var versionTapCount = 0
    @State private var lastVersionTapAt: Date?

    // Diagnostics export — see the Email Diagnostics row and generateDiagnostics().
    @State private var diagnosticsText: String?
    @State private var isGeneratingDiagnostics = false
    #if DEBUG
    @State private var debugHangCount = 0
    #endif
    @State private var showingMailComposer = false
    @State private var showingDiagnosticsFallback = false
    @State private var path: [SettingsRoute]
    @State private var notifications: UNAuthorizationStatus?

    init(path: [SettingsRoute] = []) {
        _path = State(initialValue: path)
    }

    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= Self.twoColumnWidth
            Group {
                if wide {
                    twoColumns(width: geo.size.width, fold: DuoFold.read(from: geo))
                } else {
                    oneColumn
                }
            }
            // Two columns always show a page. Writing it down means narrowing
            // the window stays on it instead of jumping back to the list.
            .onChange(of: wide, initial: true) { _, wide in
                if wide, path.isEmpty { path = [startPage] }
            }
            // A team that's gone (deleted, left, or removed by sync) can't keep
            // its page open.
            .onChange(of: store.teams.map(\.id)) { _, ids in
                if let open = path.lazy.compactMap(\.teamID).first, !ids.contains(open) {
                    path = wide ? [startPage] : []
                }
            }
        }
    }

    // MARK: - Layout

    private static let twoColumnWidth: CGFloat = 700

    /// The team the coach is working on.
    private var startPage: SettingsRoute {
        store.activeTeamID.map { .team($0) } ?? .account
    }

    private var oneColumn: some View {
        NavigationStack(path: $path) {
            list(wide: false)
                .navigationTitle("Settings")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { doneButton }
                .navigationDestination(for: SettingsRoute.self) { route in
                    page(route).toolbar { doneButton }
                }
        }
    }

    /// Splits at the fold when there is one, so nothing lands on it.
    private func twoColumns(width: CGFloat, fold: DuoFold?) -> some View {
        let root = path.first ?? startPage
        let left = fold.map { $0.splitX - $0.gutter / 2 } ?? min(350, width * 0.42)
        let gutter = max(fold?.gutter ?? 0, 1)
        return HStack(spacing: 0) {
            NavigationStack {
                list(wide: true)
                    // The Duo's status strip is on the far right, past the
                    // other half. This half doesn't leave room for it.
                    .ignoresSafeArea(.container, edges: .trailing)
                    .navigationTitle("Settings")
                    .navigationBarTitleDisplayMode(.large)
            }
            .frame(width: left)

            Color.clear.frame(width: gutter)

            NavigationStack(path: Binding(
                get: { Array(path.dropFirst()) },
                set: { path = [root] + $0 }
            )) {
                page(root)
                    .toolbar { doneButton }
                    .navigationDestination(for: SettingsRoute.self) { route in
                        page(route).toolbar { doneButton }
                    }
            }
            // A new page, not the old one with its edits handed another team.
            .id(root)
            .frame(maxWidth: .infinity)
        }
        // Behind both, so the line always runs the full height.
        .background {
            HStack(spacing: 0) {
                Color.clear.frame(width: left)
                DuoGutter(fold: fold)
                Color.clear
            }
            .background(Color(.systemGroupedBackground))
            .ignoresSafeArea()
        }
    }

    /// Opens a page: pushed in one column, shown on the right in two.
    @ViewBuilder
    private func row(_ route: SettingsRoute, wide: Bool, @ViewBuilder label: () -> some View) -> some View {
        if wide {
            let selected = (path.first ?? startPage) == route
            Button {
                path = [route]
            } label: {
                label()
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .listRowBackground(selected ? Color.accentColor.opacity(0.15) : Color(.secondarySystemGroupedBackground))
            .accessibilityAddTraits(selected ? .isSelected : [])
        } else {
            NavigationLink(value: route, label: label)
        }
    }

    private var doneButton: some ToolbarContent {
        ToolbarItem(placement: .confirmationAction) {
            Button("Done") { dismiss() }
        }
    }

    @ViewBuilder
    private func page(_ route: SettingsRoute) -> some View {
        switch route {
        case .account:            AccountPage()
        case .signIn:             SignInView()
        case .addTeam:            AddTeamPage { path = [.team($0)] }
        case .tour:               tourPage
        case .support:            supportPage
        case .team(let id):       TeamPage(teamID: id)
        case .teamInfo(let id):   TeamInfoPage(teamID: id)
        case .gameFormat(let id): GameFormatPage(teamID: id)
        case .fairPlay(let id):   FairPlayRulesView(teamID: id)
        case .pitching(let id):   PitchingRulesView(teamID: id)
        case .coaches(let id):    TeamCoachesPage(teamID: id)
        case .backup(let id):     TeamBackupPage(teamID: id)
        }
    }

    // MARK: - The list

    private func list(wide: Bool) -> some View {
        List {
            youSection(wide: wide)
            teamsSection(wide: wide)
            appSection

            Section("Help") {
                row(.tour, wide: wide) {
                    SettingsLabel("Tour and Tips", systemImage: "lightbulb")
                }
                row(.support, wide: wide) {
                    SettingsLabel("Contact Support", systemImage: "envelope")
                }
            }

            #if DEBUG
            Section {
                DebugProOverridePicker()
            } header: {
                Text("Debug")
            } footer: {
                Text("Debug builds only. Forces the Pro entitlement on or off so both versions can be tested without StoreKit.")
            }
            Section {
                HStack {
                    Text("Recorded Hangs")
                    Spacer()
                    Text("\(debugHangCount)").foregroundStyle(.secondary)
                }
                Text("Simulate a 3-Second Hang")
                    .foregroundStyle(Color.accentColor)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                    .onTapGesture {
                        Thread.sleep(forTimeInterval: 3)
                        // The watchdog writes its record a tick after the
                        // main thread comes back.
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                            debugHangCount = HangRecorder.shared.recordCount
                        }
                    }
                Text("Clear Recorded Hangs")
                    .foregroundStyle(debugHangCount > 0 ? Color.red : .secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                    .onTapGesture {
                        HangRecorder.shared.clear()
                        debugHangCount = 0
                    }
            } footer: {
                Text("Debug builds only. Main-thread freezes of 2 s or more, whole-app pauses in the foreground (a debugger or iOS stopping the app), and MetricKit hang reports with call stacks, which arrive after a relaunch. Each record says whether a debugger was attached. Email Diagnostics includes them.")
            }
            .onAppear { debugHangCount = HangRecorder.shared.recordCount }
            #endif

            versionLine
        }
        .sheet(isPresented: $showingSiriShortcuts) {
            SiriShortcutsView()
        }
        .fullScreenCover(isPresented: $showingPaywall) {
            ProGate(source: "settings", navTitle: "Stack the Lineup Pro")
                .environmentObject(purchaseManager)
        }
        .alert("Create Test Team", isPresented: $showingSeedConfirmation) {
            TextField("Team name", text: $seedTeamName)
            Button("Create") { runSeed() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Creates a team with 10 fake players, 5 archived games, templates and a schedule. Your real teams are not affected.")
        }
        .alert(seedSucceeded ? "Test Team Created" : "Couldn't Create Test Team",
               isPresented: $showingSeedDoneAlert) {
            Button("OK") { if seedSucceeded { dismiss() } }
        } message: {
            Text(seedSucceeded
                 ? "\"\(seededTeamName)\" is now your active team, with 10 players and 5 archived games. Delete it when you're done."
                 : "The team wasn't added. Check the console for the cause.")
        }
        .alert("Onboarding Reset", isPresented: $showingResetTipsDoneAlert) {
            Button("OK") {}
        } message: {
            Text("Close and reopen the app to see the welcome cards again.")
        }
        .task(id: scenePhase) {
            // Re-read on the way back from iOS Settings, where it may change.
            notifications = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        }
    }

    private func youSection(wide: Bool) -> some View {
        Section {
            row(.account, wide: wide) {
                HStack(spacing: 12) {
                    Image(systemName: account.isSignedIn ? "person.crop.circle.fill" : "person.crop.circle")
                        .font(.largeTitle)
                        .foregroundStyle(account.isSignedIn ? Color.secondary : Color.accentColor)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(account.isSignedIn
                             ? (account.name ?? AccountLabel.title(email: account.email, name: nil))
                             : "Account")
                            .font(.headline)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        HStack(spacing: 6) {
                            // The dot the gear showed to get the coach here.
                            if account.isLoaded, !account.isSignedIn {
                                Circle().fill(Color.orange).frame(width: 8, height: 8)
                            }
                            Text(account.isSignedIn ? "Account, Pro and sign out" : "Not signed in")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if purchaseManager.showsLockedUI {
                UpgradeRow { showingPaywall = true }
            }
        }
    }

    private func teamsSection(wide: Bool) -> some View {
        Section("Teams") {
            ForEach(store.teams) { team in
                row(.team(team.id), wide: wide) {
                    HStack(spacing: 12) {
                        Circle()
                            .fill(team.color)
                            .frame(width: 30, height: 30)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(team.displayName)
                                .lineLimit(1)
                            Text(store.settingsSubtitle(for: team))
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            row(.addTeam, wide: wide) {
                Label {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Add a Team")
                            .foregroundStyle(Color.accentColor)
                        Text("Start fresh, join one or import a file")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                } icon: {
                    Image(systemName: "plus.circle")
                        .foregroundStyle(Color.accentColor)
                }
            }
        }
    }

    private var appSection: some View {
        Section("App") {
            Button(action: openNotifications) {
                HStack {
                    SettingsLabel("Notifications", systemImage: "bell")
                    Spacer()
                    if let notifications {
                        Text(notifications == .denied ? "Off" : notifications == .notDetermined ? "Not set up" : "On")
                            .foregroundStyle(Color.secondary)
                    }
                }
            }
            // The permanent home for the phrase list. AskSiriTip fires once and
            // points here; without this row the voice features are only
            // findable by guessing the right words.
            Button {
                showingSiriShortcuts = true
            } label: {
                SettingsLabel("Siri Shortcuts", systemImage: "mic")
            }
        }
    }

    /// iOS owns the switch, so this opens it there. Before iOS has ever asked,
    /// there is no switch to open yet: ask first.
    private func openNotifications() {
        if notifications == .notDetermined {
            Task {
                let granted = (try? await UNUserNotificationCenter.current()
                    .requestAuthorization(options: [.alert, .sound, .badge])) ?? false
                notifications = granted ? .authorized : .denied
                if granted { DeviceTokenManager.shared.registerForRemoteNotifications() }
            }
        } else if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
            UIApplication.shared.open(url)
        }
    }

    // MARK: - Version line (two hidden gestures)

    /// Tap 7 times for the sample-team seeder; press and hold 1.5s to reset the
    /// welcome cards and tips. Nothing on screen hints at either, and both ask
    /// before doing anything.
    ///
    /// The seeder is deliberately not the long press: press-and-hold on a
    /// version string is how iOS users select and copy text, so a real coach
    /// can reach it by accident. Seeding is additive (it adds "Test Team" and
    /// leaves every other team alone), but the new team syncs to their other
    /// devices, which is a confusing thing to happen unprompted.
    private var versionLine: some View {
        Section {
            Text(Self.versionText)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
                .onTapGesture(perform: countVersionTap)
                .onLongPressGesture(minimumDuration: 1.5) { showingResetTipsConfirmation = true }
                .confirmationDialog("Reset Onboarding?", isPresented: $showingResetTipsConfirmation, titleVisibility: .visible) {
                    Button("Reset Welcome and Tips", role: .destructive) {
                        resetOnboardingFlags()
                        showingResetTipsDoneAlert = true
                    }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text("Resets the welcome cards, every tour tip, and the What's New sheet so they appear again. Your data is not affected.")
                }
                .listRowBackground(Color.clear)
        }
    }

    private static let versionText: String = {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "?"
        let build = info?["CFBundleVersion"] as? String ?? "?"
        return "Stack the Lineup \(version) (\(build))"
    }()

    /// Taps must be within 2s of each other, so a stray tap while scrolling
    /// never accumulates toward the threshold.
    private func countVersionTap() {
        let now = Date()
        if let last = lastVersionTapAt, now.timeIntervalSince(last) > 2 {
            versionTapCount = 1
        } else {
            versionTapCount += 1
        }
        lastVersionTapAt = now

        if versionTapCount >= 7 {
            versionTapCount = 0
            lastVersionTapAt = nil
            seedTeamName = suggestedSeedName()
            showingSeedConfirmation = true
        }
    }

    // MARK: - Help pages

    private var tourPage: some View {
        List {
            Section {
                // Re-entry for anyone who skipped or dismissed the tour.
                // TourInSettingsTip sends a coach who skipped the welcome here.
                Button {
                    TipsConfigurator.restartTour()
                    showingTourRestartedAlert = true
                } label: {
                    Label("Take the Tour", systemImage: "figure.walk.motion")
                }
                Button {
                    showingQuickTips = true
                } label: {
                    Label("Quick Tips", systemImage: "lightbulb")
                }
            }
        }
        .navigationTitle("Tour and Tips")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showingQuickTips) {
            QuickTipsView()
        }
        .alert("Tour Reset", isPresented: $showingTourRestartedAlert) {
            Button("OK") { dismiss() }
        } message: {
            Text("Close and reopen the app, then tips will appear again as you move through the tabs.")
        }
    }

    private var supportPage: some View {
        List {
            Section {
                Button {
                    if let url = URL(string: "mailto:support@stackthelineup.com") {
                        UIApplication.shared.open(url)
                    }
                } label: {
                    Label("Email Support", systemImage: "envelope")
                }
            } footer: {
                Text("support@stackthelineup.com")
            }

            // Emails a PII-safe state snapshot to support. No player, coach, or
            // team names: see DiagnosticsReport. Given to coaches to send when a
            // sharing or sync issue is otherwise invisible from our side.
            Section {
                Button {
                    generateDiagnostics()
                } label: {
                    HStack {
                        Label("Email Diagnostics", systemImage: "stethoscope")
                        Spacer()
                        if isGeneratingDiagnostics { ProgressView() }
                    }
                }
                .disabled(isGeneratingDiagnostics)
            } footer: {
                Text("For when support asks, or a team isn't syncing. No player, coach or team names are included.")
            }
        }
        .navigationTitle("Contact Support")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showingMailComposer) {
            if let diagnosticsText {
                MailComposeView(
                    recipient: "support@stackthelineup.com",
                    subject: "Stack the Lineup diagnostics",
                    body: "Tell us what happened here — the diagnostics are attached and repeated below.\n\n\(diagnosticsText)",
                    attachmentText: diagnosticsText,
                    attachmentFilename: "stl-diagnostics.txt",
                    onFinish: { showingMailComposer = false }
                )
                .ignoresSafeArea()
            }
        }
        .sheet(isPresented: $showingDiagnosticsFallback) {
            if let diagnosticsText, let data = diagnosticsText.data(using: .utf8) {
                ShareSheet(items: [data], filename: "stl-diagnostics.txt")
            }
        }
    }

    /// Builds the diagnostics snapshot, then presents Mail pre-addressed to
    /// support — or the share sheet when the device has no Mail account, so the
    /// coach can still send it however they like. Async only for the iCloud
    /// account-status round-trip inside the report.
    private func generateDiagnostics() {
        guard !isGeneratingDiagnostics else { return }
        isGeneratingDiagnostics = true
        Task {
            let text = await DiagnosticsReport.generate(store: store, purchaseManager: purchaseManager)
            diagnosticsText = text
            isGeneratingDiagnostics = false
            if MFMailComposeViewController.canSendMail() {
                showingMailComposer = true
            } else {
                showingDiagnosticsFallback = true
            }
        }
    }

    /// Seeds under the entered name and reports honestly.
    ///
    /// Lives outside `body` on purpose: SettingsView's body is already close to
    /// the type-checker's budget, and inlining this tipped it over.
    private func runSeed() {
        let trimmed = seedTeamName.trimmingCharacters(in: .whitespaces)
        seededTeamName = trimmed.isEmpty ? "Test Team" : trimmed
        // Only claim success when a team actually appeared. This used to be
        // unconditional, which made a failed seed look exactly like a good one.
        seedSucceeded = DebugDataSeeder.seed(into: store, name: seededTeamName) != nil
        showingSeedDoneAlert = true
    }

    /// A name that isn't already taken, so seeding a second and third team
    /// doesn't produce three identical rows in the switcher. Prefilled rather
    /// than forced — the field is editable and this is only the suggestion.
    private func suggestedSeedName() -> String {
        let base     = "Test Team"
        let existing = Set(store.teams.map(\.name))
        guard existing.contains(base) else { return base }
        var n = 2
        while existing.contains("\(base) \(n)") { n += 1 }
        return "\(base) \(n)"
    }

    /// Clears the welcome cards, then wipes the TipKit datastore so every tour
    /// tip is eligible again.
    /// Restores the whole first-run experience, not just part of it: the welcome
    /// cover, the TipKit tour, and the What's New sheet. What's New was missing
    /// here, so resetting left the release notes suppressed at their last-seen
    /// version and there was no way to see them again.
    private func resetOnboardingFlags() {
        UserDefaults.standard.removeObject(forKey: "hasCompletedTutorial")
        WhatsNewManager.reset()
        TipsConfigurator.restartTour()
    }
}

// MARK: - Preview

#Preview {
    SettingsView()
        .environmentObject(LineupStore())
        .environmentObject(PurchaseManager())
        .environmentObject(AccountManager.shared)
}


#if DEBUG
/// Debug-only control for `PurchaseManager.proTestingOverride`. Re-derives the
/// entitlement as soon as it changes so the whole app flips without a relaunch.
private struct DebugProOverridePicker: View {
    @EnvironmentObject var purchaseManager: PurchaseManager

    private enum Choice: String, CaseIterable {
        case real = "StoreKit"
        case pro = "Force Pro"
        case free = "Force Free"
    }

    @State private var choice: Choice = {
        switch PurchaseManager.proTestingOverride {
        case .some(true):  return .pro
        case .some(false): return .free
        case .none:        return .real
        }
    }()

    var body: some View {
        Picker("Pro entitlement", selection: $choice) {
            ForEach(Choice.allCases, id: \.self) { Text($0.rawValue).tag($0) }
        }
        .pickerStyle(.segmented)
        .onChange(of: choice) { _, newValue in
            switch newValue {
            case .real: PurchaseManager.setProTestingOverride(nil)
            case .pro:  PurchaseManager.setProTestingOverride(true)
            case .free: PurchaseManager.setProTestingOverride(false)
            }
            Task { await purchaseManager.checkEntitlement() }
        }
    }
}
#endif
