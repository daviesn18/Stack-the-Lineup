import Foundation

/// The outcome of the most recent CloudKit share-acceptance attempt.
///
/// Recorded so a silent accept failure leaves evidence. Accepting used to only
/// log on failure, which made a failed "Join" indistinguishable from a working
/// one — "I tapped Join and nothing happened" had nothing on-device to point at.
/// The diagnostics report prints this, and the app tells the coach when an invite
/// didn't take. `detail` is a friendly, name-free string (from
/// `CloudKitManager.friendlyMessage` — fixed strings and record names only, never
/// a person), so it is safe for the support report. Local-only: one device's
/// record of what it last tried to join, never synchronised.
nonisolated struct ShareAcceptOutcome: Codable, Sendable, Equatable {
    var succeeded: Bool
    var at: Date
    /// Empty on success; a friendly, name-free description on failure.
    var detail: String
    /// The share's hierarchical root record name, when CloudKit provided one.
    var rootRecordName: String?
}

// MARK: - TeamStorage
//
// Single source of truth for READING the persisted `[Team]` blob.
//
// Both LineupStore.applyStoredData() and the App Intents layer read through here.
// An intent that decoded storage on its own path would silently drift from the
// app the first time the local-vs-iCloud arbitration rules changed, so there is
// deliberately only one implementation of that logic.
//
// Read-only by design. Writes stay in LineupStore.saveLocalOnly(), which owns the
// CloudKit push, the KV-store safety threshold, and the widget snapshot bridge.
//
// `nonisolated` because App Intents `perform()` runs off the main actor and must
// be able to call this. Nothing here touches UI state.

nonisolated enum TeamStorage {

    // MARK: - Storage Keys
    // LineupStore.saveLocalOnly() writes these same keys.

    static let teamsKey      = "stl_teams"
    static let savedAtKey    = "stl_teams_saved_at"
    static let activeTeamKey = "stl_active_team_id"

    /// Teams this device deleted. Local-only and deliberately NOT mirrored to
    /// the iCloud KV store: it guards this device against its own delete failing
    /// or being deferred, and pushing it to the shared KV blob would let a debug
    /// build's tombstones suppress teams on a real device.
    static let tombstonesKey = "stl_deleted_teams"

    // MARK: - Tombstones

    static func loadTombstones(defaults: UserDefaults = .standard) -> TeamTombstones {
        guard let data = defaults.data(forKey: tombstonesKey),
              let decoded = try? JSONDecoder().decode(TeamTombstones.self, from: data)
        else { return TeamTombstones() }
        return decoded
    }

    static func saveTombstones(_ tombstones: TeamTombstones, defaults: UserDefaults = .standard) {
        guard let data = try? JSONEncoder().encode(tombstones) else { return }
        defaults.set(data, forKey: tombstonesKey)
    }

    /// Record names for teams deleted elsewhere that the coach chose to keep
    /// here. Local-only for the same reason as the tombstones.
    static let declinedDeletionsKey = "stl_declined_remote_deletions"

    static func loadDeclinedDeletions(defaults: UserDefaults = .standard) -> Set<String> {
        Set(defaults.stringArray(forKey: declinedDeletionsKey) ?? [])
    }

    static func saveDeclinedDeletions(_ names: Set<String>, defaults: UserDefaults = .standard) {
        defaults.set(Array(names), forKey: declinedDeletionsKey)
    }

    /// Record names this device has seen arrive through the shared database —
    /// the durable form of `Team.isSharedParticipant`.
    ///
    /// THE FLAG CANNOT DO THIS JOB. `Team.init(from:)` forces
    /// `isSharedParticipant` to false on every decode and only `fetchSharedTeams`
    /// stamps it true again, so it is accurate only for teams that are *still*
    /// shared. A team the head coach deleted is by definition absent from that
    /// fetch, so it decodes as an ordinary owned team on the next cold launch and
    /// the deletion becomes undetectable. Writing the record name down at the
    /// moment it arrives is what survives the relaunch.
    ///
    /// Local-only, like the tombstones: this is one device's record of what it
    /// received, not state to synchronise.
    static let receivedSharesKey = "stl_received_share_records"

    static func loadReceivedShares(defaults: UserDefaults = .standard) -> Set<String> {
        Set(defaults.stringArray(forKey: receivedSharesKey) ?? [])
    }

    static func saveReceivedShares(_ names: Set<String>, defaults: UserDefaults = .standard) {
        defaults.set(Array(names), forKey: receivedSharesKey)
    }

    // MARK: - Teams Moved Elsewhere (Merge 1)
    //
    // CloudKit teams this device holds that another device moved to an
    // account (their record carries movedToAccountAt). They stay read-only
    // here until the account copy is adopted or the team is deleted. A ledger,
    // not a flag on Team, because a later CloudKit fetch decodes the record's
    // JSON and would reset any flag. Local-only.
    static let movedTeamsKey = "stl_moved_to_account_teams"

    static func loadMovedTeams(defaults: UserDefaults = .standard) -> Set<UUID> {
        Set((defaults.stringArray(forKey: movedTeamsKey) ?? []).compactMap(UUID.init(uuidString:)))
    }

    static func saveMovedTeams(_ ids: Set<UUID>, defaults: UserDefaults = .standard) {
        defaults.set(ids.map(\.uuidString), forKey: movedTeamsKey)
    }

    // Merge 1 slice 6: the CloudKit records this device moved to the account,
    // waiting to be deleted once idle for 90 days. Local-only: only the
    // device that moved a team retires its record.
    static let movedRecordsKey = "stl_moved_cloudkit_records"

    static func loadMovedRecords(defaults: UserDefaults = .standard) -> [MovedCloudKitRecord] {
        guard let data = defaults.data(forKey: movedRecordsKey),
              let decoded = try? JSONDecoder().decode([MovedCloudKitRecord].self, from: data)
        else { return [] }
        return decoded
    }

    static func saveMovedRecords(_ records: [MovedCloudKitRecord], defaults: UserDefaults = .standard) {
        guard let data = try? JSONEncoder().encode(records) else { return }
        defaults.set(data, forKey: movedRecordsKey)
    }

    // MARK: - Last Share-Accept Outcome
    //
    // The result of the most recent `CKContainer.accept`. Written by SceneDelegate
    // the moment accept returns or throws, read by DiagnosticsReport and surfaced
    // to the coach on failure. See `ShareAcceptOutcome`. Local-only.
    static let lastShareAcceptKey = "stl_last_share_accept"

    static func loadLastShareAccept(defaults: UserDefaults = .standard) -> ShareAcceptOutcome? {
        guard let data = defaults.data(forKey: lastShareAcceptKey),
              let decoded = try? JSONDecoder().decode(ShareAcceptOutcome.self, from: data)
        else { return nil }
        return decoded
    }

    static func saveLastShareAccept(_ outcome: ShareAcceptOutcome, defaults: UserDefaults = .standard) {
        guard let data = try? JSONEncoder().encode(outcome) else { return }
        defaults.set(data, forKey: lastShareAcceptKey)
    }

    // MARK: - Pending Record Deletions
    //
    // Record names whose CloudKit deletion has not been confirmed yet. deleteTeam
    // used to fire the delete and forget it; a delete that hit a throttle or an
    // offline blip left the record on the server, the tombstone hid the failure
    // locally, and a fresh install (no tombstones) then re-downloaded the
    // survivor as a "zombie" team. This queue is retried on every sync until
    // CloudKit confirms the record is gone. Local-only, like the tombstones.
    static let pendingDeletionsKey = "stl_pending_record_deletions"

    static func loadPendingDeletions(defaults: UserDefaults = .standard) -> Set<String> {
        Set(defaults.stringArray(forKey: pendingDeletionsKey) ?? [])
    }

    static func savePendingDeletions(_ names: Set<String>, defaults: UserDefaults = .standard) {
        defaults.set(Array(names), forKey: pendingDeletionsKey)
    }

    // MARK: - Load Result

    /// The three outcomes callers must handle differently.
    ///
    /// `empty` and `decodeFailed` are deliberately NOT collapsed into "no teams".
    /// Treating a decode failure as an empty store is exactly what would let a
    /// schema mismatch cascade into migrateOrCreateDefaultTeam() and overwrite
    /// iCloud with a blank team — see the SAFETY RULE on applyStoredData().
    enum LoadResult {
        /// Storage held a blob and it decoded cleanly.
        case loaded(teams: [Team], activeID: UUID?)
        /// Genuine first launch — no blob in either store.
        case empty(activeID: UUID?)
        /// A blob exists but will not decode. Callers must leave existing state alone.
        case decodeFailed
    }

    // MARK: - Source Arbitration

    /// Whether the iCloud KV copy should win over the local one.
    /// Cloud wins only when it exists and is strictly newer; ties go local.
    static func shouldPreferCloudBlob(cloudData: Data?, cloudSavedAt: TimeInterval,
                                      localData: Data?, localSavedAt: TimeInterval) -> Bool {
        guard cloudData != nil else { return false }
        guard localData != nil else { return true }
        return cloudSavedAt > localSavedAt
    }

    // MARK: - Load

    /// Reads the teams blob from UserDefaults and the iCloud KV store and returns
    /// whichever copy has the newer save-timestamp, decoded. Safe to call repeatedly.
    ///
    /// DEBUG builds read local data only: the KV store is shared across every
    /// install of the bundle ID on the same Apple ID with no dev/prod split, so a
    /// debug read/write pair can clobber real devices. This caused the July 2026
    /// data wipe.
    ///
    /// `defaults` is injectable **for tests only**; production always wants
    /// `.standard`. The unit tests run inside the real app as their test host, so
    /// `.standard` there is the *live app's* store — and `LineupStore.saveLocalOnly()`
    /// writes these same three keys from a detached `Task`. A test that cleared the
    /// keys could have the app write them back before it read, which is exactly what
    /// made `testNoStoredDataReportsEmpty` fail on any simulator that had ever held a
    /// roster. Passing a private suite removes the shared mutable state rather than
    /// trying to out-race it. Note this injects the *local* store only: the KV store
    /// is untouched because DEBUG never reads it.
    static func load(defaults: UserDefaults = .standard,
                     accountsRoot: URL = AccountTeamStore.defaultRoot) -> LoadResult {
        let blob = loadBlob(defaults: defaults)

        // Teams in the signed-in coach's account (Merge 0b) live in their own
        // files, never in the blob. They join whatever the blob holds; an id in
        // both is the account's copy (the blob one is a leftover from before the
        // team moved). A blob that won't decode still reports decodeFailed, so
        // the SAFETY RULE on applyStoredData() holds whatever the account has.
        guard let store = AccountTeamStore.current(defaults: defaults, root: accountsRoot),
              case .loaded(let accountTeams) = store.loadTeams(), !accountTeams.isEmpty
        else { return blob }

        switch blob {
        case .decodeFailed:
            return .decodeFailed
        case .empty(let activeID):
            return .loaded(teams: accountTeams.map(normalizingLogs), activeID: activeID)
        case .loaded(let teams, let activeID):
            let accountIDs = Set(accountTeams.map(\.id))
            return .loaded(teams: teams.filter { !accountIDs.contains($0.id) } + accountTeams.map(normalizingLogs),
                           activeID: activeID)
        }
    }

    /// The account teams' ids, so LineupStore knows which teams save to the
    /// account rather than the blob. Empty when signed out.
    static func accountTeamIDs(defaults: UserDefaults = .standard,
                               accountsRoot: URL = AccountTeamStore.defaultRoot) -> Set<UUID> {
        guard let store = AccountTeamStore.current(defaults: defaults, root: accountsRoot),
              case .loaded(let teams) = store.loadTeams() else { return [] }
        return Set(teams.map(\.id))
    }

    private static func normalizingLogs(_ team: Team) -> Team {
        var t = team
        t.gameLogs = t.gameLogs.sorted { $0.gameDate > $1.gameDate }
        return t
    }

    /// The UserDefaults / iCloud KV blob: device-only and CloudKit teams.
    private static func loadBlob(defaults: UserDefaults) -> LoadResult {
        let local = StoredBlob(data: defaults.data(forKey: teamsKey),
                               activeID: defaults.string(forKey: activeTeamKey))
        let tombstones = loadTombstones(defaults: defaults)

        #if DEBUG
        return resolveBlob(local, fallback: nil, tombstones: tombstones)
        #else
        let icloud = NSUbiquitousKeyValueStore.default
        var cloud = StoredBlob(data: icloud.data(forKey: teamsKey),
                               activeID: icloud.string(forKey: activeTeamKey))
        let preferCloud = shouldPreferCloudBlob(
            cloudData:    cloud.data,
            cloudSavedAt: icloud.double(forKey: savedAtKey),
            localData:    local.data,
            localSavedAt: defaults.double(forKey: savedAtKey)
        )
        if preferCloud {
            cloud.activeID = cloud.activeID ?? local.activeID
            return resolveBlob(cloud, fallback: local, tombstones: tombstones)
        }
        return resolveBlob(StoredBlob(data: local.data, activeID: local.activeID ?? cloud.activeID),
                           fallback: nil, tombstones: tombstones)
        #endif
    }

    /// One stored copy of the blob, and the team that was open when it was saved.
    struct StoredBlob {
        var data: Data?
        var activeID: String?
    }

    /// Decodes the chosen copy, leaving out teams deleted on this device.
    ///
    /// Another device that still has a deleted team keeps publishing it to the
    /// shared KV store. Once every other team is in an account, this device
    /// doesn't publish its own (empty) blob, so the other copy is always the
    /// newer one: the "Unnamed Team" deleted on the iPhone came back from the
    /// iPad each time the app became active, and the other way round.
    ///
    /// `fallback` is this device's own copy, used when the iCloud one holds
    /// nothing but deleted teams, so that copy can't empty this device or change
    /// which team is open.
    static func resolveBlob(_ preferred: StoredBlob, fallback: StoredBlob?,
                            tombstones: TeamTombstones) -> LoadResult {
        let activeID = preferred.activeID.flatMap { UUID(uuidString: $0) }

        guard let data = preferred.data else { return .empty(activeID: activeID) }

        guard let decoded = try? JSONDecoder().decode([Team].self, from: data) else {
            return .decodeFailed
        }

        let kept = decoded.filter { !tombstones.blocks(teamID: $0.id, recordName: $0.ckRecordName) }
        if kept.isEmpty, !decoded.isEmpty, let fallback, fallback.data != nil {
            return resolveBlob(fallback, fallback: nil, tombstones: tombstones)
        }

        // Sort each team's game logs by gameDate descending — corrects any logs
        // stored out of order due to the archive-order bug.
        return .loaded(teams: kept.map(normalizingLogs), activeID: activeID)
    }

    // MARK: - Intent Convenience

    /// Flat read for callers that only need the data, with no interest in the
    /// first-launch/decode-failure distinction — i.e. every App Intent, which
    /// should report "no teams yet" identically in both cases rather than
    /// attempting recovery. Never mutates storage.
    ///
    /// `defaults` is injectable for tests on the same terms as `load(defaults:)`.
    static func loadTeamsForReading(defaults: UserDefaults = .standard) -> (teams: [Team], activeTeam: Team?) {
        guard case .loaded(let teams, let activeID) = load(defaults: defaults) else {
            return ([], nil)
        }
        let active = teams.first { $0.id == activeID } ?? teams.first
        return (teams, active)
    }
}
