//
//  LineupStore+AccountSync.swift
//  Lineup Builder
//
//  Merge 0b: how LineupStore keeps account teams in step with Supabase.
//
//  Account teams are edited exactly like any other team: the ~70 mutators call
//  save(), which writes the account file at once and, for an account team,
//  schedules a sync pass 2 seconds after the last edit (instead of a CloudKit
//  push). A pass also runs on foreground and on sign-in, and is flushed when
//  the app leaves the foreground.
//
//  The pass itself runs in SupabaseTeamSync, off the main actor. The coach can
//  keep editing while it runs; `applySyncOutcome` folds any such edits onto
//  the merged team rather than letting the merge overwrite them, and schedules
//  another pass to send them.
//

import Combine
import Foundation
import Network
import os
import Supabase
import SwiftUI
import UIKit

extension LineupStore {

    // MARK: - Account changes

    /// Follows the signed-in account. Called once, from init.
    func startFollowingAccount() {
        // Under unit tests, a session the simulator kept from a manual run
        // would sign every test store in to that real account and start sync
        // passes against it. Tests sign in explicitly instead.
        guard !Self.isRunningUnitTests else { return }
        AccountNetworkWatcher.shared.onReconnect = { [weak self] in
            guard let self else { return }
            Task { await self.removeAccountIfDeleted() }
            guard self.accountSync != nil else { return }
            Log.sync.notice("Back online; syncing account teams")
            self.syncAccount()
        }
        accountObserver = AccountManager.shared.$user
            .map { $0?.id.uuidString.lowercased() }
            .removeDuplicates()
            .sink { [weak self] userID in
                guard let userID else { return }
                self?.accountDidSignIn(userID)
            }
        // The session ended, or was already gone at launch.
        accountEndObserver = AccountManager.shared.$user
            .combineLatest(AccountManager.shared.$isLoaded)
            .map { user, isLoaded in isLoaded && user == nil }
            .removeDuplicates()
            .sink { [weak self] ended in
                guard ended else { return }
                Task { await self?.removeAccountIfDeleted() }
            }
    }

    nonisolated static let isRunningUnitTests =
        ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil

    /// A coach is signed in (at launch, or just now). Signing out is not
    /// handled here: only an explicit sign-out, or an account that was deleted
    /// (`removeAccountIfDeleted`), may remove account teams from the device,
    /// never a session that lapses.
    func accountDidSignIn(_ userID: String) {
        if AccountTeamStore.signedInAccount() != userID {
            if let previous = AccountTeamStore.current() { putAway(previous) }
            AccountTeamStore.setSignedInAccount(userID)
            // Show this account's teams (an empty folder on a first sign-in;
            // the sync pass below brings the account's teams down).
            load()
        }
        // Every time, so devices that signed in before 4.0 (51) get it too.
        AccountTeamStore.setAccountServer(SupabaseConfig.environment)
        if accountSync == nil, let store = AccountTeamStore.current() {
            accountSync = makeAccountSync(store)
        }
        syncAccount()
        // A move cut short (the app was killed mid-move) resumes or rolls back.
        Task { await resumeTeamMoves() }
    }

    /// A different account signed in while `previous`'s teams were still here,
    /// because its session lapsed. They leave the screen, and must not be saved
    /// or synced into the new account. Its folder stays, with any edits that
    /// never synced, for when that coach signs back in, unless the account was
    /// deleted.
    private func putAway(_ previous: AccountTeamStore) {
        let server = AccountTeamStore.accountServer()
        if let old = accountSync { Task { await old.close() } }
        forgetAccountTeams()
        Log.sync.notice("Another account signed in; put the last one's teams away")
        Task {
            guard server == SupabaseConfig.environment, await accountWasDeleted(previous.userID) else { return }
            // Signed back in to it meanwhile: not ours to delete.
            guard AccountTeamStore.signedInAccount() != previous.userID else { return }
            try? previous.wipe()
        }
    }

    /// Drops the account's teams and sync state from memory.
    private func forgetAccountTeams() {
        accountSync = nil
        accountSyncStatus = nil
        accountSyncDebouncer.flush()   // nothing to send any more; clears the timer
        let ids = accountTeamIDs
        accountTeamIDs = []
        accountEditCounts = [:]
        setTeamAccess([:])
        teams.removeAll { ids.contains($0.id) }
        if let id = activeTeamID, ids.contains(id) { activeTeamID = teams.first?.id }
    }

    /// The session ended without a sign-out here. Usually it lapsed, and the
    /// teams stay. But the account may have been deleted on the web or another
    /// device, which promises to erase it "on every device": then they go.
    ///
    /// Only a clear "no such account" from the server that account is on counts.
    /// Offline, an error, or a build that talks to the other server (staging and
    /// production share this device's storage) all leave the teams alone.
    func removeAccountIfDeleted(isSignedIn: @MainActor () -> Bool = { AccountManager.shared.isSignedIn }) async {
        guard let userID = AccountTeamStore.signedInAccount(), !isSignedIn(),
              AccountTeamStore.accountServer() == SupabaseConfig.environment,
              await accountWasDeleted(userID),
              // Signed in, or signed out properly, while the server answered.
              AccountTeamStore.signedInAccount() == userID, !isSignedIn() else { return }
        await removeDeletedAccount(userID)
    }

    /// The same check while still signed in, after a sync pass. Deleting an
    /// account doesn't cancel the sign-ins already on other devices: they keep
    /// working for up to an hour, in which the pass just finds the teams gone
    /// and new ones could never be saved. Returns whether the account is gone.
    func signOutIfAccountDeleted(_ sync: SupabaseTeamSync) async -> Bool {
        // A team on its way into the account settles first (it rolls back when
        // the account is gone). The next pass asks again.
        guard movingTeamID == nil, let userID = AccountTeamStore.signedInAccount(),
              AccountTeamStore.accountServer() == SupabaseConfig.environment,
              await accountWasDeleted(userID),
              // Signed out, or in to another account, while the server answered.
              accountSync === sync, AccountTeamStore.signedInAccount() == userID else { return false }
        guard await removeDeletedAccount(userID) else { return false }
        await endDeletedSession()
        return true
    }

    /// Takes a deleted account off this device and says so. Returns false,
    /// changing nothing, if things moved on while it looked for unfinished moves.
    @discardableResult
    private func removeDeletedAccount(_ userID: String) async -> Bool {
        let moves = await accountSync?.moveRecords() ?? [:]
        guard movingTeamID == nil, AccountTeamStore.signedInAccount() == userID else { return false }
        // A move cut short never reached the account, so the team is still the
        // coach's own: it stays, as it was before the move.
        for (id, record) in moves where record.phase == .uploading && accountTeamIDs.contains(id) {
            rollBackMove(id, record: record)
        }
        let hadTeams = !accountTeamIDs.isEmpty
        Log.sync.notice("The account was deleted elsewhere; removing it from this device")
        await removeAccountFromDevice()
        showSyncNote(hadTeams ? "Your account was deleted, so its teams were removed from this device."
                              : "Your account was deleted, so you're signed out on this device.")
        return true
    }

    /// True only when the server says the account doesn't exist.
    nonisolated static func askServerIfDeleted(_ userID: String) async -> Bool {
        // Unit tests run sync passes with made-up accounts; they inject answers.
        guard !isRunningUnitTests else { return false }
        do {
            let exists: Bool = try await supabase.rpc("account_exists", params: ["p_user": userID]).execute().value
            return !exists
        } catch {
            Log.sync.notice("Couldn't check whether the account still exists; keeping its teams")
            return false
        }
    }

    /// After an explicit sign-out or account deletion: the account's teams
    /// leave this device and its folder is deleted (a security gate item: no
    /// account data stays behind). Device-only and CloudKit teams stay.
    func removeAccountFromDevice() async {
        let store = AccountTeamStore.current()
        await accountSync?.close()
        AccountTeamStore.setSignedInAccount(nil)

        let removed = accountTeamIDs.count
        forgetAccountTeams()
        do { try store?.wipe() } catch {
            Log.storage.error("Couldn't delete the account folder: \(error.localizedDescription, privacy: .public)")
        }
        Log.sync.notice("Removed \(removed, privacy: .public) account team(s) from this device")

        if teams.isEmpty {
            // Every team was in the account. Start fresh, as on a first launch.
            load()
        } else {
            saveLocalOnly()
        }
    }

    /// Account teams with changes the server doesn't have yet, plus team
    /// deletes still waiting. What sign-out warns about.
    func accountPendingCount() async -> Int {
        guard let sync = accountSync else { return 0 }
        let ids = accountTeamIDs
        return await sync.pendingCount(teams: teams.filter { ids.contains($0.id) })
    }

    /// Name-free lines for the diagnostics report.
    func accountDiagnosticsLines() async -> [String] {
        guard AccountTeamStore.signedInAccount() != nil else { return ["Account teams: signed out"] }
        var lines = ["Account teams (\(accountTeamIDs.count)): \(accountSyncStatus.map(AccountSyncText.line) ?? "not synced yet")"]
        lines.append("  pending changes: \(await accountPendingCount())   conflicts settled: \(accountSyncStatus?.conflictCount ?? 0)")
        if let sync = accountSync { lines += await sync.diagnostics() }
        return lines
    }

    // MARK: - Running a pass

    /// Starts a sync pass now, or right after the one running. No-op when
    /// signed out.
    func syncAccount() {
        guard let sync = accountSync else { return }
        if accountSyncRunning {
            accountSyncAgain = true
            return
        }
        accountSyncRunning = true

        // A pass that starts as the app goes to the background gets the few
        // seconds iOS allows to finish, instead of being frozen mid-push.
        let background = UIApplication.shared.beginBackgroundTask(withName: "account-sync")

        Task { [weak self] in
            guard let self else { return }
            await self.performAccountPass(sync)
            if background != .invalid { UIApplication.shared.endBackgroundTask(background) }
        }
    }

    /// Runs a pass and waits for it: after the one already running, if any.
    /// A move needs its pass finished before the read-back. Nil when signed out.
    @discardableResult
    func syncAccountAndWait() async -> TeamSyncOutcome? {
        while accountSyncRunning {
            try? await Task.sleep(for: .milliseconds(100))
        }
        guard let sync = accountSync else { return nil }
        accountSyncRunning = true   // no suspension since the check: still ours
        return await performAccountPass(sync)
    }

    /// One pass. The caller has set `accountSyncRunning`.
    @discardableResult
    private func performAccountPass(_ sync: SupabaseTeamSync) async -> TeamSyncOutcome {
        let ids = accountTeamIDs
        let accountTeams = teams.filter { ids.contains($0.id) }
        // A team moved to the account on another device isn't excluded: its
        // account copy comes down as an added team and is adopted (Merge 1).
        let others = Set(teams.map(\.id)).subtracting(ids).subtracting(movedAwayTeamIDs)
        let counts = accountEditCounts

        let outcome = await sync.sync(teams: accountTeams, excluding: others)
        // Before applying: a deleted account's teams come back as "removed", and
        // the coach would lose them without being told why.
        if accountSync === sync, await signOutIfAccountDeleted(sync) {
            accountSyncRunning = false
            accountSyncAgain = false
            return outcome
        }
        // Signed out, or in to another account, while the pass ran: its teams
        // don't belong here any more.
        if accountSync === sync { applySyncOutcome(outcome, editCountsAtStart: counts) }
        accountSyncRunning = false
        if accountSyncAgain {
            accountSyncAgain = false
            syncAccount()
        }
        return outcome
    }

    /// Sends any edit still waiting on the debounce. Call when leaving the
    /// foreground.
    func flushAccountSync() {
        accountSyncDebouncer.flush()
    }

    // MARK: - Applying a pass

    func applySyncOutcome(_ outcome: TeamSyncOutcome, editCountsAtStart: [UUID: Int]) {
        accountSyncStatus = outcome.status
        var changed = false
        var editedDuringPass = false

        for m in outcome.merged {
            guard accountTeamIDs.contains(m.team.id),
                  let idx = teams.firstIndex(where: { $0.id == m.team.id }) else { continue }
            let current = teams[idx]
            var result = m.team
            var slots = m.slots

            if accountEditCounts[m.team.id, default: 0] != editCountsAtStart[m.team.id, default: 0] {
                // Edited while the pass ran: the pass merged an older copy.
                // Fold the newer edits onto its result (the same three-way
                // merge, with the pass's starting point as the base).
                let now = TeamRowMapper.rows(from: current, slots: &slots, base: m.snapshotRows).rows
                let passed = TeamRowMapper.rows(from: m.team, slots: &slots, base: m.snapshotRows).rows
                let folded = TeamRowsMerge.merge(base: m.snapshotRows, local: now, server: passed).rows
                result = TeamRowMapper.team(from: folded, local: current).team
                editedDuringPass = true
            }

            var a = slots, b = slots
            let before = TeamRowMapper.rows(from: current, slots: &a).rows
            let after = TeamRowMapper.rows(from: result, slots: &b).rows
            if before != after {
                teams[idx] = result
                changed = true
                Log.sync.notice("Applied account changes to team \(result.id, privacy: .public)")
            }
        }

        // Lost access to someone else's team: say so, by name, before it goes.
        let lostNames = outcome.lostAccessTeamIDs.compactMap { id in teams.first(where: { $0.id == id })?.name }

        for id in outcome.removedTeamIDs where accountTeamIDs.contains(id) {
            // Never remove the last team: the app always has one to show.
            guard teams.count > 1 else {
                Log.sync.notice("Team \(id, privacy: .public) is gone from the account but is the only team; keeping it")
                continue
            }
            teams.removeAll { $0.id == id }
            accountTeamIDs.remove(id)
            accountEditCounts[id] = nil
            if activeTeamID == id { activeTeamID = teams.first?.id }
            changed = true
            Log.sync.notice("Removed team \(id, privacy: .public): deleted from the account elsewhere")
        }

        // The first account teams to reach this device (the pass after a first
        // sign-in): if the coach is looking at the empty team a fresh install
        // makes, open the account's team instead. See `opensAccountTeam`.
        let hadAccountTeams = !accountTeamIDs.isEmpty
        var firstAddedID: UUID?

        for team in outcome.addedTeams {
            if adoptMovedTeam(team) {
                changed = true
                continue
            }
            guard !teams.contains(where: { $0.id == team.id }) else { continue }
            teams.append(team)
            accountTeamIDs.insert(team.id)
            if firstAddedID == nil { firstAddedID = team.id }
            changed = true
            Log.sync.notice("Added team \(team.id, privacy: .public) from the account")
        }

        if let id = firstAddedID,
           Self.opensAccountTeam(hadAccountTeams: hadAccountTeams,
                                 active: teams.first(where: { $0.id == activeTeamID }),
                                 activeIsAccountTeam: activeTeamID.map(accountTeamIDs.contains) ?? false) {
            let emptyID = activeTeamID
            activeTeamID = id
            DeviceTokenManager.shared.refreshTokenForCurrentTeam(store: self)
            // The empty team was only there so the app had something to show.
            // Deleted the normal way, so a CloudKit copy goes too and can't
            // come back from the next fetch.
            if let emptyID { deleteTeam(id: emptyID, signal: false) }
            Log.sync.notice("Opened account team \(id, privacy: .public) in place of the empty default team")
        }

        // A refused team can't be changed from this account: show it read-only
        // rather than letting edits pile up that will never send.
        for id in outcome.refusedTeamIDs {
            if let idx = teams.firstIndex(where: { $0.id == id }), !teams[idx].isReadOnly {
                teams[idx].isReadOnly = true
                changed = true
            }
        }

        // A viewer's team is read-only, and an editor's isn't (Merge 4). The
        // role can change (the owner switches the link), so this runs every pass.
        for (id, access) in outcome.access {
            guard let idx = teams.firstIndex(where: { $0.id == id }) else { continue }
            let readOnly = !access.canEdit || outcome.refusedTeamIDs.contains(id)
            if teams[idx].isReadOnly != readOnly {
                teams[idx].isReadOnly = readOnly
                changed = true
            }
        }
        if outcome.accessFetched {
            setTeamAccess(outcome.access.filter { accountTeamIDs.contains($0.key) })
        }

        if changed { saveLocalOnly() }
        if editedDuringPass, let id = accountTeamIDs.first { accountSyncDebouncer.schedule(id) }
        if let name = lostNames.first {
            showSyncNote(lostNames.count == 1 ? "You no longer have access to \(name)."
                                              : "You no longer have access to \(lostNames.count) shared teams.")
        }

        // The game this coach had open was archived elsewhere and the pass moved
        // on (Merge 3). Say so, and who, for the team on screen; another team
        // just opens its next game when the coach goes to it.
        if let id = activeTeamID, let archived = outcome.archivedOpenGames[id] {
            showSyncNote(archived.message)
            Analytics.signal("lineup.openGame.archivedElsewhere", parameters: ["byMe": archived.byMe ? "true" : "false"])
        }
    }

    /// A short note at the bottom of the screen, gone after a few seconds.
    private func showSyncNote(_ text: String) {
        reuseToast = text
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(5))
            if reuseToast == text { reuseToast = nil }
        }
    }

    /// Whether a pass that added account teams should open one of them. Only
    /// when these are the first account teams on the device, and the open
    /// team is a device team with nothing in it: the "Unnamed Team" every
    /// install starts with. A team the coach has put anything into stays open.
    nonisolated static func opensAccountTeam(hadAccountTeams: Bool, active: Team?, activeIsAccountTeam: Bool) -> Bool {
        guard !hadAccountTeams, !activeIsAccountTeam else { return false }
        guard let active else { return true }
        return active.isUntouchedDefault
    }
}

extension Team {
    /// True for a team nobody has put anything into: what `Team()` makes on a
    /// fresh install. Any roster, lineup, schedule, history, template, name,
    /// color or rule change counts as data. Shared teams never qualify.
    nonisolated var isUntouchedDefault: Bool {
        let blank = Team()
        let lineupEmpty = lineup.opponent.isEmpty
            && lineup.battingOrder.isEmpty
            && lineup.absentPlayerIDs.isEmpty
            && lineup.innings.allSatisfy { $0.assignments.isEmpty }
        return name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && players.isEmpty
            && gameLogs.isEmpty
            && scheduledGames.isEmpty
            && calendarSubscriptionURL == nil
            && lineupTemplates.isEmpty
            && gameLineups.isEmpty
            && lineupEmpty
            && colorHex == blank.colorHex
            && gameInningCount == blank.gameInningCount
            && !isReadOnly
            && !isSharedParticipant
            && Self.sameEncoding(fairPlayConfig, blank.fairPlayConfig)
            && Self.sameEncoding(pitchingConfig, blank.pitchingConfig)
    }

    /// The rule configs aren't Equatable; compare their encodings.
    private nonisolated static func sameEncoding<T: Encodable>(_ a: T, _ b: T) -> Bool {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return (try? encoder.encode(a)) == (try? encoder.encode(b))
    }
}


// MARK: - Status text

/// The one-line sync status Settings and diagnostics show. Fixed strings only.
nonisolated enum AccountSyncText {
    static func line(_ status: AccountSyncStatus) -> String {
        switch status.state {
        case .upToDate: return "All changes saved to your account."
        case .pending(let n): return n == 1 ? "1 team has changes waiting to sync." : "\(n) teams have changes waiting to sync."
        case .offline: return "Offline. Changes will sync when you're back online."
        case .signInNeeded: return "Sign in again to sync your changes."
        case .failed(let message): return message
        }
    }
}

// MARK: - Network

/// Follows the device's connection: publishes `isOnline` for the offline
/// strip, and calls `onReconnect` when the device comes back online so edits
/// made offline go out without waiting for the next foreground.
@MainActor
final class AccountNetworkWatcher: ObservableObject {
    static let shared = AccountNetworkWatcher()

    @Published private(set) var isOnline = true
    var onReconnect: (() -> Void)?
    private let monitor = NWPathMonitor()

    /// Nonisolated to avoid the iOS 26.0-26.3 isolated-deinit crash; see
    /// AutoFillNLConstraintService's deinit.
    nonisolated deinit {}

    private init() {
        #if DEBUG
        // Launch argument for checking the offline strip in the simulator,
        // which can't be taken offline.
        if ProcessInfo.processInfo.arguments.contains("-STLSimulateOffline") {
            isOnline = false
            return
        }
        #endif
        // @Sendable: the handler runs on the monitor's queue. A main-actor closure
        // here would trap on entry under Swift 6 (see objc-observer trap).
        monitor.pathUpdateHandler = { @Sendable [weak self] path in
            let online = path.status == .satisfied
            Task { @MainActor in
                guard let self else { return }
                let wasOnline = self.isOnline
                self.isOnline = online
                if online && !wasOnline { self.onReconnect?() }
            }
        }
        monitor.start(queue: DispatchQueue(label: "account-network"))
    }
}

// MARK: - Offline strip

/// A thin strip across the top of every screen while the open team is an
/// account team and its changes can't reach the server. Information, not an
/// error: the changes are safe on the device and go out on their own.
struct AccountOfflineStrip: View {
    @ObservedObject var store: LineupStore
    @ObservedObject private var network = AccountNetworkWatcher.shared

    private var isShowing: Bool {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-STLSimulateOffline") { return true }
        #endif
        guard store.accountTeamIDs.contains(store.activeTeam.id) else { return false }
        if case .offline = store.accountSyncStatus?.state { return true }
        return !network.isOnline
    }

    var body: some View {
        if isShowing {
            HStack(spacing: 6) {
                Image(systemName: "icloud.slash")
                Text("Offline. Changes will sync when connectivity is restored.")
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
            }
            .font(.footnote.weight(.medium))
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .background(.bar, ignoresSafeAreaEdges: .top)
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Offline. Your changes are saved on this device and will sync when you're back online.")
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}
