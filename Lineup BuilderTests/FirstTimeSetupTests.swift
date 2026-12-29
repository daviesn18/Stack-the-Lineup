import XCTest
import SwiftUI
@testable import Lineup_Builder

/// Which setup screen comes next.
final class FirstTimeSetupStepTests: XCTestCase {

    private func next(signedIn: Bool = false, declined: Bool = false, loaded: Bool = false,
                      hasTeam: Bool = false, incoming: Bool = false) -> FirstTimeSetup.Step {
        FirstTimeSetup.next(signedIn: signedIn, declinedAccount: declined, teamsLoaded: loaded,
                            hasTeam: hasTeam, teamIncoming: incoming)
    }

    func testANewCoachIsOfferedAnAccountThenNamesATeam() {
        XCTAssertEqual(next(), .account)
        XCTAssertEqual(next(declined: true), .team)
        XCTAssertEqual(next(signedIn: true, loaded: true), .team)
    }

    func testSigningInWaitsForTheAccountsTeams() {
        XCTAssertEqual(next(signedIn: true), .loadingTeams)
        XCTAssertEqual(next(signedIn: true, loaded: true, hasTeam: true), .done)
    }

    func testSigningInAfterNotNowStillWaits() {
        XCTAssertEqual(next(signedIn: true, declined: true), .loadingTeams)
    }

    func testACoachWithATeamIsNotAskedToNameOne() {
        XCTAssertEqual(next(hasTeam: true), .account)
        XCTAssertEqual(next(declined: true, hasTeam: true), .done)
    }

    func testAnInviteOrFileSkipsSetup() {
        XCTAssertEqual(next(incoming: true), .done)
        XCTAssertEqual(next(signedIn: true, incoming: true), .done)
    }
}

/// Where the first team goes, and that the empty one never lingers.
@MainActor
final class FirstTeamTests: XCTestCase {

    private var store: LineupStore!
    private var previousAccount: String?
    private let testAccount = UUID().uuidString.lowercased()
    private var blankID: UUID!

    override func setUp() async throws {
        previousAccount = AccountTeamStore.signedInAccount()
        AccountTeamStore.setSignedInAccount(nil)
        store = LineupStore()
        let blank = Team()
        blankID = blank.id
        store.teams = [blank]
        store.activeTeamID = blank.id
        store.accountTeamIDs = []
    }

    override func tearDown() async throws {
        store = nil
        try? AccountTeamStore(userID: testAccount).wipe()
        AccountTeamStore.setSignedInAccount(previousAccount)
    }

    func testSignedOutTheEmptyTeamTakesTheName() {
        XCTAssertFalse(store.hasTeamOfTheirOwn)
        store.startFirstTeam(name: "Cubs", color: .red, gameInningCount: 6)

        XCTAssertEqual(store.teams.map(\.id), [blankID])
        XCTAssertEqual(store.activeTeam.name, "Cubs")
        XCTAssertEqual(store.activeTeam.gameInningCount, 6)
        XCTAssertFalse(store.activeTeam.coachName.isEmpty)
        XCTAssertTrue(store.accountTeamIDs.isEmpty)
        XCTAssertTrue(store.hasTeamOfTheirOwn)
    }

    func testSignedInTheTeamIsMadeInTheAccount() {
        AccountTeamStore.setSignedInAccount(testAccount)
        store.startFirstTeam(name: "Cubs", color: .red, gameInningCount: 6)

        XCTAssertEqual(store.teams.map(\.name), ["Cubs"])
        XCTAssertNotEqual(store.activeTeam.id, blankID)
        XCTAssertEqual(store.activeTeam.gameInningCount, 6)
        XCTAssertEqual(store.accountTeamIDs, [store.activeTeam.id])
        XCTAssertFalse(store.pendingCloudPushIDs.contains(store.activeTeam.id))
    }

    func testAnImportedFileReplacesTheEmptyTeam() {
        var file = Team()
        file.name = "Blue Jays"
        store.startFirstTeam(importing: file)

        XCTAssertEqual(store.teams.map(\.name), ["Blue Jays"])
        XCTAssertEqual(store.activeTeam.name, "Blue Jays")
    }

    func testATeamWithSomethingInItIsNeverReplaced() {
        store.teams[0].name = "Reds"
        store.startFirstTeam(name: "Cubs", color: .red, gameInningCount: 6)

        XCTAssertEqual(Set(store.teams.map(\.name)), ["Reds", "Cubs"])
        XCTAssertEqual(store.activeTeam.name, "Cubs")
    }

    func testATeamFromICloudOpensInPlaceOfTheEmptyOne() {
        var reds = Team()
        reds.name = "Reds"
        store.teams.append(reds)
        store.leaveBlankTeam()

        XCTAssertEqual(store.teams.map(\.id), [reds.id])
        XCTAssertEqual(store.activeTeam.name, "Reds")
    }

    /// Seen on the iPad 2026-12-28: a leftover copy of a team moved to another
    /// account came back from iCloud, and setup never asked for a team name.
    func testALeftoverCopyOfAMovedTeamIsNotATeamOfTheirOwn() {
        var moved = Team()
        moved.name = "Team Sync"
        store.teams.append(moved)
        XCTAssertTrue(store.hasTeamOfTheirOwn)
        store.movedAwayTeamIDs.insert(moved.id)
        XCTAssertFalse(store.hasTeamOfTheirOwn)
        store.movedAwayTeamIDs.remove(moved.id)
    }

    func testTheEmptyTeamStaysWhenThereIsNothingElse() {
        store.leaveBlankTeam()
        XCTAssertEqual(store.teams.map(\.id), [blankID])
    }
}
