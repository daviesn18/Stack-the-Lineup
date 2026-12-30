import SwiftUI
import TipKit

// MARK: - GameLogDetailView
// Read-only view for a single archived game log.
// Shows batting order and the full 7-inning defensive grid.
// Innings beyond inningsPlayed are visually dimmed.

struct GameLogDetailView: View {
    @EnvironmentObject var store: LineupStore
    @EnvironmentObject var purchaseManager: PurchaseManager
    let log: GameLog

    @State private var showingPitchCountEdit = false
    @State private var showingNotesEdit = false
    @State private var showingOverwriteAlert = false
    @State private var showingSaveTemplate = false
    @State private var showingTemplatePaywall = false

    /// Mirror of `Tour.history.currentTip`, driven by `currentTipUpdates`.
    /// Reading `currentTip` straight from the body doesn't work here: TipKit
    /// advances an ordered group asynchronously, so when the coach dismisses
    /// HistoryCopyGameTip nothing re-renders this view and ReuseSaveTemplateTip
    /// never gets a chance to present. Same fix as GameLogsView's lead tip.
    @State private var currentHistoryTip: (any Tip)?

    /// Re-reads the ordered group's current tip after one runloop turn, so
    /// dismissing HistoryCopyGameTip advances to ReuseSaveTemplateTip in place
    /// rather than only on re-entry. `currentTipUpdates` doesn't deliver an
    /// `.actionPerformed` advance; the hop lets TipKit recompute first. Backlog 3.4.
    private func advanceHistoryTip() {
        Task { @MainActor in currentHistoryTip = Tour.history.currentTip }
    }

    private static let archivedAtFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateStyle = .medium
        f.timeStyle = .short
        return f
    }()

    private var archivedAtString: String {
        "Archived \(Self.archivedAtFormatter.string(from: log.archivedAt))"
    }

    private var orderedPlayers: [PlayerSnapshot] {
        log.battingOrder.compactMap { id in log.snapshot(for: id) }
    }

    /// Pitch count entries resolved to display names, sorted by pitches descending.
    private var pitchCountEntries: [(name: String, pitches: Int)] {
        log.pitchCounts
            .compactMap { (uuidString, count) -> (String, Int)? in
                guard count > 0, let uuid = UUID(uuidString: uuidString) else { return nil }
                let name = log.snapshot(for: uuid)?.displayName
                    ?? store.players.first(where: { $0.id == uuid })?.displayName
                    ?? "Unknown"
                return (name, count)
            }
            .sorted { $0.1 > $1.1 }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {

                // Game Info
                GroupBox {
                    VStack(spacing: 0) {
                        infoRow(label: "Date", value: log.gameDate.formatted(date: .long, time: .omitted))
                        Divider().padding(.vertical, 6)
                        infoRow(label: "Opponent", value: log.opponent.isEmpty ? "No Opponent" : log.opponent)
                        Divider().padding(.vertical, 6)
                        infoRow(label: "Innings Played", value: "\(log.inningsPlayed) of \(log.innings.count)")
                        Divider().padding(.vertical, 6)
                        infoRow(label: "Archived", value: archivedAtString, valueFont: .caption)
                        if !log.archivedBy.isEmpty {
                            Divider().padding(.vertical, 6)
                            infoRow(label: "Archived by", value: log.archivedBy, valueFont: .caption)
                        }
                    }
                }
                .padding(.horizontal)
                .padding(.top)

                // Recap: Pro, like the Siri version (GameRecapIntent)
                if purchaseManager.isPro, let team = store.teams.first(where: { $0.id == store.activeTeamID }) {
                    recapSection(GameRecapBuilder.build(log: log, team: team))
                }

                // Pitch Counts — shown to Pro users, always accessible for retroactive entry
                if purchaseManager.isPro {
                    HStack {
                        Text("Pitch Counts")
                            .font(.headline)
                        Spacer()
                        Button {
                            showingPitchCountEdit = true
                        } label: {
                            Label(
                                pitchCountEntries.isEmpty ? "Add" : "Edit",
                                systemImage: pitchCountEntries.isEmpty ? "plus.circle" : "pencil"
                            )
                            .font(.subheadline)
                        }
                    }
                    .padding(.horizontal)
                    .padding(.top, 24)
                    .padding(.bottom, 8)

                    GroupBox {
                        if pitchCountEntries.isEmpty {
                            Button {
                                showingPitchCountEdit = true
                            } label: {
                                HStack {
                                    Image(systemName: "figure.baseball.pitcher")
                                        .foregroundStyle(.secondary)
                                    Text("No pitch counts recorded. Tap Add to enter them.")
                                        .font(.callout)
                                        .foregroundStyle(.secondary)
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        } else {
                            VStack(spacing: 0) {
                                ForEach(Array(pitchCountEntries.enumerated()), id: \.offset) { index, entry in
                                    if index > 0 { Divider().padding(.vertical, 4) }
                                    HStack {
                                        Text(entry.name)
                                        Spacer()
                                        Text("\(entry.pitches) pitches")
                                            .foregroundColor(.secondary)
                                            .font(.subheadline)
                                    }
                                }
                            }
                        }
                    }
                    .padding(.horizontal)
                }

                // Batting Order
                Text("Batting Order")
                    .font(.headline)
                    .padding(.horizontal)
                    .padding(.top, 24)
                    .padding(.bottom, 8)

                GroupBox {
                    if orderedPlayers.isEmpty {
                        Text("No batting order recorded")
                            .foregroundColor(.secondary)
                            .font(.callout)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        VStack(spacing: 0) {
                            ForEach(Array(orderedPlayers.enumerated()), id: \.element.id) { index, snap in
                                if index > 0 { Divider().padding(.vertical, 4) }
                                HStack {
                                    Text("\(index + 1).")
                                        .font(.headline)
                                        .foregroundColor(.secondary)
                                        .frame(width: 32, alignment: .leading)
                                    Text(snap.displayName)
                                    Spacer()
                                    if !snap.number.isEmpty {
                                        Text("#\(snap.number)")
                                            .font(.caption)
                                            .foregroundColor(.secondary)
                                    }
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal)

                // Defensive Grid
                Text("Defensive Positions")
                    .font(.headline)
                    .padding(.horizontal)
                    .padding(.top, 24)
                    .padding(.bottom, 8)

                ArchivedPositionGridView(log: log)

                // Game Notes
                HStack {
                    Text("Game Notes")
                        .font(.headline)
                    Spacer()
                    Button {
                        showingNotesEdit = true
                    } label: {
                        Label(
                            log.notes.isEmpty ? "Add" : "Edit",
                            systemImage: log.notes.isEmpty ? "plus.circle" : "pencil"
                        )
                        .font(.subheadline)
                    }
                }
                .padding(.horizontal)
                .padding(.top, 24)
                .padding(.bottom, 8)

                GroupBox {
                    if log.notes.isEmpty {
                        Button {
                            showingNotesEdit = true
                        } label: {
                            HStack {
                                Image(systemName: "note.text")
                                    .foregroundStyle(.secondary)
                                Text("No notes recorded. Tap Add to write some.")
                                    .font(.callout)
                                    .foregroundStyle(.secondary)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    } else {
                        Text(log.notes)
                            .font(.callout)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.horizontal)

                reuseSection
                    .padding(.bottom, 32)
            }
        }
        .navigationTitle(log.opponent.isEmpty ? "Game Log" : "vs. \(log.opponent)")
        .navigationBarTitleDisplayMode(.inline)
        .background(Color(.systemGroupedBackground))
        .alert("Overwrite current game?", isPresented: $showingOverwriteAlert) {
            Button("Cancel", role: .cancel) { }
            Button("Copy") { copyToCurrentGame() }
        } message: {
            Text(overwriteMessage)
        }
        .sheet(isPresented: $showingPitchCountEdit) {
            RetroactivePitchCountSheet(log: log)
                .environmentObject(store)
        }
        .sheet(isPresented: $showingNotesEdit) {
            NotesEditSheet(log: log)
                .environmentObject(store)
        }
        .sheet(isPresented: $showingSaveTemplate) {
            TemplateLockEditorView(sourceLog: log, onSaved: { showToast("Template saved") })
                .environmentObject(store)
                .environmentObject(purchaseManager)
        }
        .fullScreenCover(isPresented: $showingTemplatePaywall) {
            ProGate(source: "lineup_template", navTitle: "Lineup Templates") {
                TemplateLockPreviewView()
            }
            .environmentObject(purchaseManager)
        }
    }

    // MARK: - Recap

    /// What a coach repeats to a parent. The card names every player; the
    /// shared text is the one Siri speaks, which counts past the first three.
    @ViewBuilder
    private func recapSection(_ recap: GameRecap) -> some View {
        HStack {
            Text("Recap")
                .font(.headline)
            Spacer()
            ShareLink(item: recap.spokenSummary) {
                Label("Share", systemImage: "square.and.arrow.up")
                    .font(.subheadline)
            }
            .accessibilityLabel("Share recap")
        }
        .padding(.horizontal)
        .padding(.top, 24)
        .padding(.bottom, 8)

        GroupBox {
            VStack(alignment: .leading, spacing: 10) {
                Text("\(Plural.innings(recap.inningsPlayed)) played. \(recap.pitchingSentence ?? "No pitchers recorded.")")
                if recap.fieldingMinimumSkipped {
                    recapLine("Too short to judge against your fielding-innings minimum.",
                              systemImage: "info.circle", color: .secondary)
                }
                if recap.isFairPlayClean {
                    recapLine(recap.fieldingMinimumSkipped ? "Nothing else was flagged." : "Everyone met your fair play rules.",
                              systemImage: "checkmark.circle.fill", color: .green)
                } else {
                    ForEach(recap.fairPlayIssues, id: \.predicate) { issue in
                        recapLine(issue.sentence(), systemImage: "exclamationmark.triangle.fill", color: .orange)
                    }
                }
            }
            .font(.callout)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal)
    }

    private func recapLine(_ text: String, systemImage: String, color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: systemImage)
                .foregroundStyle(color)
                .accessibilityHidden(true)
            Text(text)
        }
    }

    // MARK: - Reuse This Game

    /// The two reuse actions, pinned below the read-only game detail. A
    /// grouped section rather than a toolbar menu: it's the only place these
    /// actions exist, so they have to be visible without being hunted for.
    private var reuseSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Reuse this game")
                .font(.subheadline)
                .textCase(.uppercase)
                .foregroundColor(.secondary)
                .padding(.horizontal)
                .padding(.top, 24)

            GroupBox {
                VStack(spacing: 0) {
                    reuseRow(title: "Copy to current game", systemImage: "doc.on.doc") {
                        // Nothing to overwrite means nothing to warn about.
                        if store.currentGameHasLineup {
                            showingOverwriteAlert = true
                        } else {
                            copyToCurrentGame()
                        }
                    }
                    .tourTip(currentHistoryTip as? HistoryCopyGameTip, arrowEdge: .top,
                             onAdvance: advanceHistoryTip)
                    Divider().padding(.vertical, 4)
                    reuseRow(title: "Save as template", systemImage: "bookmark") {
                        attemptSaveAsTemplate()
                    }
                    .tourTip(currentHistoryTip as? ReuseSaveTemplateTip, arrowEdge: .top,
                             onAdvance: advanceHistoryTip)
                }
            }
            .padding(.horizontal)
        }
        .task {
            // currentTipUpdates only yields non-nil tips, so seed from
            // currentTip once to pick up whatever is already pending.
            currentHistoryTip = Tour.history.currentTip
            for await tip in Tour.history.currentTipUpdates {
                currentHistoryTip = tip
            }
        }
    }

    @ViewBuilder
    private func reuseRow(title: String, systemImage: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: systemImage)
                Text(title)
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .padding(.vertical, 2)
    }

    /// Spelled out because copying overwrites whatever is in the current
    /// lineup. Players who have left the roster since this game are dropped
    /// silently, so the alert is the only place that's mentioned.
    private var overwriteMessage: String {
        let current = store.lineup.opponent
        let currentLabel = current.isEmpty ? "Your current game" : "Your current game vs \(current)"
        let sourceLabel = log.opponent.isEmpty ? "this game" : "vs \(log.opponent)"
        return "\(currentLabel) already has a batting order and positions. Copying from \(sourceLabel) replaces them. Players no longer on your roster are skipped."
    }

    private func copyToCurrentGame() {
        // applyGameLog sets copiedFromGameOpponent, which ContentView watches
        // to switch to the Lineup tab. The toast is owned by ContentView for
        // the same reason — this screen is on its way off.
        store.applyGameLog(log)
        showToast("Copied to current game")
    }

    private func showToast(_ text: String) {
        store.reuseToast = text
        Task {
            try? await Task.sleep(for: .seconds(2.8))
            store.reuseToast = nil
        }
    }

    /// Same gate as the lineup's own Save as Template action: first template
    /// is free, additional templates are Pro.
    private func attemptSaveAsTemplate() {
        if store.lineupTemplates.isEmpty || purchaseManager.isPro {
            showingSaveTemplate = true
        } else {
            showingTemplatePaywall = true
        }
    }

    @ViewBuilder
    private func infoRow(label: String, value: String, valueFont: Font = .body) -> some View {
        HStack {
            Text(label)
                .foregroundColor(.primary)
            Spacer()
            Text(value)
                .font(valueFont)
                .foregroundColor(.secondary)
                .multilineTextAlignment(.trailing)
        }
    }
}

// MARK: - Game Log Toast
// Every short note at the bottom of the screen: History, schedule imports, and
// account sync ("You no longer have access to…").

struct GameLogToast: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.subheadline.bold())
            // The capsule is white in dark mode, so the text has to flip too.
            .foregroundColor(Color(.systemBackground))
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Capsule().fill(Color(.label)))
            .transition(.move(edge: .bottom).combined(with: .opacity))
    }
}

// MARK: - Retroactive Pitch Count Sheet

/// Lets the coach add or edit pitch counts on an already-archived game.
/// Players are sourced from the game's snapshot so names always match
/// what was on the roster at game time. The coach can also add players
/// who weren't in the snapshot (e.g. a pitcher who subbed in late).
struct RetroactivePitchCountSheet: View {
    @EnvironmentObject var store: LineupStore
    @Environment(\.dismiss) var dismiss

    let log: GameLog

    @State private var counts: [UUID: String] = [:]
    @State private var includedIDs: [UUID] = []
    @State private var showingAddPitcher = false

    /// All players in the snapshot, keyed by ID for fast lookup.
    private var snapshotByID: [UUID: PlayerSnapshot] {
        Dictionary(uniqueKeysWithValues: log.playerSnapshot.map { ($0.id, $0) })
    }

    /// Display name for a UUID — snapshot first, live roster fallback.
    private func displayName(for id: UUID) -> String {
        snapshotByID[id]?.displayName
            ?? store.players.first(where: { $0.id == id })?.displayName
            ?? "Unknown"
    }

    /// Players in the snapshot who aren't already in the list.
    private var availableToAdd: [PlayerSnapshot] {
        log.playerSnapshot
            .filter { !includedIDs.contains($0.id) }
            .sorted { $0.displayName < $1.displayName }
    }

    private var canSave: Bool { !includedIDs.isEmpty }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("Enter pitches thrown in this game. Changes update eligibility calculations going forward.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }

                if includedIDs.isEmpty {
                    Section {
                        Text("No pitchers listed. Tap Add Pitcher to enter counts.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                } else {
                    Section {
                        ForEach(includedIDs, id: \.self) { id in
                            HStack {
                                Text(displayName(for: id))
                                Spacer()
                                TextField("0", text: countBinding(for: id))
                                    .keyboardType(.numberPad)
                                    .multilineTextAlignment(.trailing)
                                    .frame(width: 64)
                                    .foregroundStyle(.blue)
                                    .fontWeight(.semibold)
                            }
                        }
                        .onDelete { offsets in
                            for i in offsets {
                                let id = includedIDs[i]
                                counts.removeValue(forKey: id)
                            }
                            includedIDs.remove(atOffsets: offsets)
                        }
                    }
                }

                Section {
                    Button {
                        showingAddPitcher = true
                    } label: {
                        Label("Add Pitcher", systemImage: "plus.circle")
                    }
                }
            }
            .navigationTitle("Pitch Counts")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .fontWeight(.semibold)
                        .disabled(!canSave)
                }
            }
            .sheet(isPresented: $showingAddPitcher) {
                RetroactivePitcherPickerSheet(available: availableToAdd) { snapshot in
                    if !includedIDs.contains(snapshot.id) {
                        includedIDs.append(snapshot.id)
                        counts[snapshot.id] = ""
                    }
                }
            }
            .onAppear { loadExisting() }
        }
    }

    private func loadExisting() {
        // Pre-populate from any existing pitch counts on the log
        var ids: [UUID] = []
        for (uuidString, count) in log.pitchCounts where count > 0 {
            if let id = UUID(uuidString: uuidString) {
                ids.append(id)
                counts[id] = "\(count)"
            }
        }
        // If no existing counts, pre-populate detected pitchers from the grid
        if ids.isEmpty {
            ids = log.innings.flatMap { inning in
                inning.assignments.compactMap { (playerID, pos) -> UUID? in
                    pos == .pitcher ? playerID : nil
                }
            }
            var seen = Set<UUID>()
            ids = ids.filter { seen.insert($0).inserted }
            for id in ids { counts[id] = "" }
        }
        includedIDs = ids
    }

    private func countBinding(for id: UUID) -> Binding<String> {
        Binding(
            get: { counts[id] ?? "" },
            set: { counts[id] = $0 }
        )
    }

    private func save() {
        var parsed: [String: Int] = [:]
        for (id, text) in counts {
            if let value = Int(text), value > 0 {
                parsed[id.uuidString] = value
            }
        }
        // replacePitchCounts replaces the entire dict so removed pitchers are cleared
        store.replacePitchCounts(parsed, for: log.id)
        Analytics.signal("pitchcounts.retroactive", parameters: [
            "pitcherCount": "\(parsed.count)"
        ])
        dismiss()
    }
}

// MARK: - Retroactive Pitcher Picker Sheet

private struct RetroactivePitcherPickerSheet: View {
    @Environment(\.dismiss) var dismiss
    let available: [PlayerSnapshot]
    let onSelect: (PlayerSnapshot) -> Void

    var body: some View {
        NavigationStack {
            Group {
                if available.isEmpty {
                    ContentUnavailableView(
                        "All players added",
                        systemImage: "person.crop.circle.badge.checkmark",
                        description: Text("Every player in this game's roster has been added.")
                    )
                } else {
                    List(available) { snap in
                        Button {
                            onSelect(snap)
                            dismiss()
                        } label: {
                            HStack {
                                Text(snap.displayName)
                                    .foregroundStyle(.primary)
                                Spacer()
                                if !snap.number.isEmpty {
                                    Text("#\(snap.number)")
                                        .foregroundStyle(.secondary)
                                        .font(.subheadline)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("Add Pitcher")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }
}

// MARK: - Notes Edit Sheet

private struct NotesEditSheet: View {
    @EnvironmentObject var store: LineupStore
    @Environment(\.dismiss) var dismiss

    let log: GameLog
    @State private var notes: String

    init(log: GameLog) {
        self.log = log
        self._notes = State(initialValue: log.notes)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextEditor(text: $notes)
                        .frame(minHeight: 120)
                } footer: {
                    Text("Score, standout moments, coaching reminders for next time.")
                }
            }
            .navigationTitle("Game Notes")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        store.updateGameLogNotes(notes, for: log.id)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
            }
        }
    }
}

// MARK: - ArchivedPositionGridView
// Read-only grid showing all players × all innings.
// Innings beyond inningsPlayed are dimmed with "—".

struct ArchivedPositionGridView: View {
    let log: GameLog

    private var orderedSnapshots: [PlayerSnapshot] {
        // Show batting order first, then anyone else
        let ordered = log.battingOrder.compactMap { id in log.snapshot(for: id) }
        let orderedIDs = Set(log.battingOrder)
        let rest = log.playerSnapshot.filter { !orderedIDs.contains($0.id) }
            .sorted { $0.displayName < $1.displayName }
        return ordered + rest
    }

    private var playerColumnWidth: CGFloat {
        let font = UIFont.preferredFont(forTextStyle: .caption1)
        let maxWidth = orderedSnapshots.reduce(CGFloat(0)) { current, snap in
            let w1 = (snap.firstName as NSString).size(withAttributes: [.font: font]).width
            let w2 = (snap.lastName as NSString).size(withAttributes: [.font: font]).width
            return max(current, max(w1, w2))
        }
        return min(max(maxWidth + 20, 60), 160)
    }

    var body: some View {
        let inningWidth: CGFloat = 44

        ScrollView(.horizontal, showsIndicators: false) {
            VStack(spacing: 0) {
                // Header row
                HStack(spacing: 0) {
                    Text("Player")
                        .font(.caption.bold())
                        .frame(width: playerColumnWidth, alignment: .leading)
                        .padding(.leading, 12)
                        .padding(.vertical, 8)

                    ForEach(0..<log.innings.count, id: \.self) { i in
                        let played = i < log.inningsPlayed
                        Text("\(i + 1)")
                            .font(.caption.bold())
                            .frame(width: inningWidth)
                            .padding(.vertical, 8)
                            .opacity(played ? 1.0 : 0.35)
                    }
                }
                .background(Color(.systemGray5))

                Divider()

                // Player rows
                ForEach(Array(orderedSnapshots.enumerated()), id: \.element.id) { rowIndex, snap in
                    VStack(spacing: 0) {
                        HStack(spacing: 0) {
                            // Name column
                            VStack(alignment: .leading, spacing: 2) {
                                Text(snap.firstName)
                                    .font(.caption.bold())
                                    .lineLimit(1)
                                Text(snap.lastName)
                                    .font(.caption2)
                                    .foregroundColor(.secondary)
                                    .lineLimit(1)
                            }
                            .frame(width: playerColumnWidth, alignment: .leading)
                            .padding(.leading, 12)
                            .padding(.vertical, 6)

                            // Inning cells
                            ForEach(0..<log.innings.count, id: \.self) { inningIndex in
                                let played = inningIndex < log.inningsPlayed
                                let position = log.innings[inningIndex].assignments[snap.id]

                                positionCell(
                                    position: position,
                                    played: played,
                                    width: inningWidth,
                                    playerName: snap.displayName,
                                    inning: inningIndex
                                )
                            }
                        }
                        .background(rowIndex.isMultiple(of: 2)
                            ? Color(.systemBackground)
                            : Color(.systemGray6).opacity(0.5))

                        Divider()
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func positionCell(
        position: FieldPosition?,
        played: Bool,
        width: CGFloat,
        playerName: String,
        inning: Int
    ) -> some View {
        let label: String = {
            guard played else { return "—" }
            return position?.rawValue ?? "—"
        }()

        let accessibilityLabel: String = {
            guard played else { return "Inning \(inning + 1) not played" }
            return position.map { "\(playerName), Inning \(inning + 1): \($0.displayName)" }
                ?? "\(playerName), Inning \(inning + 1): unassigned"
        }()

        Text(label)
            .font(.caption2.bold())
            .foregroundColor(played ? positionColor(position) : .secondary)
            .frame(width: width, height: 32)
            .opacity(played ? 1.0 : 0.3)
            .accessibilityLabel(accessibilityLabel)
    }

    private func positionColor(_ pos: FieldPosition?) -> Color {
        guard let pos else { return .secondary }
        if pos.isBench { return .secondary }
        if pos.isInfield { return .blue }
        return .green
    }
}
