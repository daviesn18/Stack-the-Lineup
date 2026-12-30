import Supabase
import XCTest
@testable import Lineup_Builder

/// A team made on this device is its coach's to share as soon as the pass that
/// uploads it finishes. The pass downloads before it uploads, so the download
/// never mentions the new team, and the sharing screen used to wait for a
/// second pass that nothing started.
@MainActor
final class NewTeamAccessTests: XCTestCase {

    private var store: LineupStore!
    private var client: SupabaseClient!
    private var previousAccount: String?
    private var previousBlob: Data?
    private var previousAccess: Data?
    private let accessKey = "accountTeamAccess.v1"
    private let userID = UUID()
    private var newTeam = Team(name: "Assistant Test Team")
    private var folder: AccountTeamStore { AccountTeamStore(userID: userID.uuidString.lowercased()) }

    override func setUp() async throws {
        previousAccount = AccountTeamStore.signedInAccount()
        previousBlob = UserDefaults.standard.data(forKey: TeamStorage.teamsKey)
        previousAccess = UserDefaults.standard.data(forKey: accessKey)
        AccountTeamStore.setSignedInAccount(nil)
        UserDefaults.standard.removeObject(forKey: accessKey)
        store = LineupStore()
        newTeam.coachName = "Nick"

        FakeServer.userID = userID
        FakeServer.refusesNewTeams = false
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [FakeServer.self]
        client = SupabaseClient(
            supabaseURL: URL(string: "http://fake.test")!, supabaseKey: "test",
            options: SupabaseClientOptions(
                auth: .init(storage: MemoryStorage(), autoRefreshToken: false),
                global: .init(session: URLSession(configuration: configuration))))
        try await client.auth.signIn(email: "coach@example.com", password: "test")

        AccountTeamStore.setSignedInAccount(userID.uuidString.lowercased())
        store.teams = [newTeam]
        store.accountTeamIDs = [newTeam.id]
        store.activeTeamID = newTeam.id
        store.accountWasDeleted = { _ in false }
        store.accountSync = SupabaseTeamSync(store: folder, client: client)
    }

    override func tearDown() async throws {
        store.accountSync = nil
        store = nil
        client = nil
        try? folder.wipe()
        AccountTeamStore.setSignedInAccount(previousAccount)
        UserDefaults.standard.set(previousBlob, forKey: TeamStorage.teamsKey)
        UserDefaults.standard.set(previousAccess, forKey: accessKey)
    }

    func testTheFirstPassMakesTheCoachTheHeadCoach() async throws {
        XCTAssertNil(store.access(for: newTeam.id))

        let outcome = await store.syncAccountAndWait()

        XCTAssertEqual(outcome?.status.state, .upToDate)
        let access = try XCTUnwrap(store.access(for: newTeam.id), "sharing would wait for another pass")
        XCTAssertTrue(access.isOwner)
        XCTAssertFalse(access.isShared)
        XCTAssertEqual(access.ownerID, userID)
        XCTAssertEqual(access.ownerDisplayName, "Nick")
        let state = await store.accountSync?.state(for: newTeam.id)
        XCTAssertEqual(state?.role, .owner)
    }

    func testATeamTheServerDidNotTakeHasNoAccessYet() async {
        FakeServer.refusesNewTeams = true
        let outcome = await store.syncAccountAndWait()
        XCTAssertNotEqual(outcome?.status.state, .upToDate)
        XCTAssertNil(store.access(for: newTeam.id), "there is nothing on the server to share")
    }
}

/// Sign-in works, the account has no teams, and writes succeed.
private nonisolated final class FakeServer: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var userID = UUID()
    nonisolated(unsafe) static var refusesNewTeams = false

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let path = request.url?.path ?? "", method = request.httpMethod ?? "GET"
        var status = 200, body = "[]"
        if path.hasPrefix("/auth/v1/token") {
            body = """
            {"access_token":"a.b.c","token_type":"bearer","expires_in":3600,
             "expires_at":\(Int(Date().timeIntervalSince1970) + 3600),"refresh_token":"r",
             "user":{"id":"\(Self.userID.uuidString.lowercased())","aud":"authenticated","role":"authenticated",
                     "email":"coach@example.com","app_metadata":{},"user_metadata":{},
                     "created_at":"2026-12-29T00:00:00Z","updated_at":"2026-12-29T00:00:00Z"}}
            """
        } else if path == "/rest/v1/teams", method == "POST", Self.refusesNewTeams {
            status = 400
            body = #"{"code":"23514","message":"rejected"}"#
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil,
                                       headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

/// Keeps the test's session out of the Keychain.
private nonisolated final class MemoryStorage: AuthLocalStorage, @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: Data] = [:]
    func store(key: String, value: Data) throws { lock.withLock { values[key] = value } }
    func retrieve(key: String) throws -> Data? { lock.withLock { values[key] } }
    func remove(key: String) throws { lock.withLock { values[key] = nil } }
}
