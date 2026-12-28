import Supabase
import XCTest
@testable import Lineup_Builder

/// An account that ends without a sign-out on this device: its teams go only
/// when the server says the account was deleted, and a different account never
/// takes them over.
@MainActor
final class DeletedAccountTests: XCTestCase {

    private var store: LineupStore!
    private var previousAccount: String?
    private var previousServer: String?
    private var previousBlob: Data?
    private let userID = UUID().uuidString.lowercased()
    private let otherID = UUID().uuidString.lowercased()
    private let device = Team(name: "Device")
    private let account = Team(name: "Account")
    private var folder: AccountTeamStore { AccountTeamStore(userID: userID) }

    override func setUp() async throws {
        previousAccount = AccountTeamStore.signedInAccount()
        previousServer = AccountTeamStore.accountServer()
        previousBlob = UserDefaults.standard.data(forKey: TeamStorage.teamsKey)
        AccountTeamStore.setSignedInAccount(nil)
        store = LineupStore()

        UserDefaults.standard.set(try JSONEncoder().encode([device]), forKey: TeamStorage.teamsKey)
        AccountTeamStore.setSignedInAccount(userID)
        AccountTeamStore.setAccountServer(SupabaseConfig.environment)
        try folder.saveTeams([account])
        store.teams = [device, account]
        store.accountTeamIDs = [account.id]
        store.activeTeamID = account.id
        let unreachable = SupabaseClient(supabaseURL: URL(string: "http://127.0.0.1:9")!, supabaseKey: "test")
        store.makeAccountSync = { SupabaseTeamSync(store: $0, client: unreachable) }
        store.accountSync = SupabaseTeamSync(store: folder, client: unreachable)
        store.accountWasDeleted = { _ in false }
    }

    override func tearDown() async throws {
        store.accountSync = nil
        store = nil
        try? folder.wipe()
        try? AccountTeamStore(userID: otherID).wipe()
        AccountTeamStore.setSignedInAccount(previousAccount)
        AccountTeamStore.setAccountServer(previousServer)
        UserDefaults.standard.set(previousBlob, forKey: TeamStorage.teamsKey)
    }

    private var folderExists: Bool { FileManager.default.fileExists(atPath: folder.directory.path) }

    private func assertKept(_ message: String, line: UInt = #line) {
        XCTAssertTrue(store.teams.contains { $0.id == account.id }, message, line: line)
        XCTAssertEqual(AccountTeamStore.signedInAccount(), userID, message, line: line)
        XCTAssertTrue(folderExists, message, line: line)
    }

    // MARK: - Deleted elsewhere

    func testADeletedAccountsTeamsLeaveAndTheRestStay() async {
        let expected = userID
        store.accountWasDeleted = { $0 == expected }
        await store.removeAccountIfDeleted(isSignedIn: { false })
        XCTAssertEqual(store.teams.map(\.id), [device.id])
        XCTAssertEqual(store.activeTeamID, device.id)
        XCTAssertNil(AccountTeamStore.signedInAccount())
        XCTAssertFalse(folderExists)
    }

    func testALapsedSessionKeepsItsTeams() async {
        await store.removeAccountIfDeleted(isSignedIn: { false })
        assertKept("the account still exists, or the server couldn't be asked")
    }

    func testNothingHappensWhileSignedIn() async {
        store.accountWasDeleted = { _ in XCTFail("asked while signed in"); return true }
        await store.removeAccountIfDeleted(isSignedIn: { true })
        assertKept("signed in")
    }

    func testSigningBackInWhileTheServerAnswersKeepsTheTeams() async {
        var signedIn = false
        store.accountWasDeleted = { _ in signedIn = true; return true }
        await store.removeAccountIfDeleted(isSignedIn: { signedIn })
        assertKept("signed in meanwhile")
    }

    func testAnAccountOnTheOtherServerIsNeverAskedAbout() async {
        store.accountWasDeleted = { _ in XCTFail("asked the wrong server"); return true }
        for server in ["somewhere else", nil] {
            AccountTeamStore.setAccountServer(server)
            await store.removeAccountIfDeleted(isSignedIn: { false })
            assertKept("server \(server ?? "unknown")")
        }
    }

    // MARK: - A different account signs in

    func testAnotherAccountDoesntTakeOverTheTeams() async throws {
        let oldSync = store.accountSync
        store.accountDidSignIn(otherID)
        XCTAssertFalse(store.teams.contains { $0.id == account.id })
        XCTAssertFalse(store.accountTeamIDs.contains(account.id))
        XCTAssertTrue(store.teams.contains { $0.id == device.id })
        XCTAssertFalse(store.accountSync === oldSync, "the old account's sync must not carry on")
        XCTAssertEqual(AccountTeamStore.signedInAccount(), otherID)
        XCTAssertTrue(folderExists, "kept for when that coach signs back in")

        store.accountDidSignIn(userID)
        XCTAssertTrue(store.teams.contains { $0.id == account.id }, "back with its own account")
    }

    func testAnotherAccountClearsADeletedOnesFolder() async throws {
        let expected = userID
        store.accountWasDeleted = { $0 == expected }
        store.accountDidSignIn(otherID)
        for _ in 0..<100 where folderExists { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertFalse(folderExists)
        XCTAssertEqual(AccountTeamStore.signedInAccount(), otherID)
    }

    // MARK: - Wording

    func testLeftoverTeamsWording() {
        XCTAssertNil(LeftoverTeamsText.message(teamNames: []))
        XCTAssertTrue(LeftoverTeamsText.message(teamNames: ["Cubs"])!.hasPrefix("Cubs is in the account"))
        XCTAssertTrue(LeftoverTeamsText.message(teamNames: ["Cubs", "Reds"])!.hasPrefix("2 teams are in the account"))
    }
}
