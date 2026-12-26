import XCTest
@testable import Lineup_Builder

// MARK: - TeamRowMapper tests (Merge 0b)
//
// The mapper is the vocabulary of the Supabase save queue: every push and pull
// compares rows built from a Team. So the property that matters most is
// stability: Team → rows → Team → rows must give identical rows, or every sync
// would see a phantom change and push forever. The rest pin the cleanup rules
// shared with web/src/data/teamPayload.ts and the lineup-slot bookkeeping.
//
// The base fixture is the web's sample fall team (a real 3.4.1 export), so the
// two platforms are tested against the same data.

@MainActor
final class TeamRowMapperTests: XCTestCase {

    // MARK: - Fixtures

    private func sampleTeam() throws -> Team {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("web/fixtures/sample-fall-team.stlteam")
        let data = try Data(contentsOf: url)
        guard case .success(let imported) = TeamImporter.parse(data: data) else {
            XCTFail("sample fixture didn't parse"); throw CocoaError(.fileReadCorruptFile)
        }
        return imported.team
    }

    /// The sample team plus what it lacks: a template with locks, a game log
    /// with pitch counts, and a working lineup with cells.
    private func richTeam() throws -> Team {
        var team = try sampleTeam()
        let p = team.players
        team.lineupTemplates = [LineupTemplate(
            name: "Opening day", battingOrder: p.map(\.id),
            positionLocks: [PositionLock(playerID: p[0].id, position: .pitcher, innings: 0...1),
                            PositionLock(playerID: p[1].id, position: .catcher, innings: 2...3)],
            createdAt: Date(timeIntervalSince1970: 1_790_000_000.123_456))]
        var inning = InningAssignment()
        inning.assignments = [p[0].id: .pitcher, p[1].id: .catcher, p[2].id: .bench]
        team.lineup.innings[0] = inning
        team.lineup.battingOrder = p.map(\.id)
        team.gameLogs = [GameLog(
            gameDate: Date(timeIntervalSince1970: 1_790_100_000.5), opponent: "Rays", inningsPlayed: 6,
            battingOrder: p.map(\.id), innings: Array(repeating: inning, count: 7),
            playerSnapshot: p.map(PlayerSnapshot.init(from:)),
            archivedAt: Date(timeIntervalSince1970: 1_790_100_500.25),
            pitchCounts: [p[0].id.uuidString: 42], archivedBy: "Coach", notes: "Good game")]
        return team
    }

    // MARK: - Stability

    func testRoundTripIsStable() throws {
        let team = try richTeam()
        var slots = LineupSlots()
        let first = TeamRowMapper.rows(from: team, slots: &slots).rows

        let (back, backSlots) = TeamRowMapper.team(from: first, local: team)
        var slots2 = backSlots
        let second = TeamRowMapper.rows(from: back, slots: &slots2, base: first).rows

        XCTAssertEqual(first, second, "Team → rows → Team → rows must not change the rows")
        XCTAssertEqual(slots2, backSlots, "a second mapping must reuse every lineup id")
    }

    func testRoundTripKeepsTheTeam() throws {
        let team = try richTeam()
        var slots = LineupSlots()
        let rows = TeamRowMapper.rows(from: team, slots: &slots).rows
        let back = TeamRowMapper.team(from: rows, local: team).team

        XCTAssertEqual(back.id, team.id)
        XCTAssertEqual(back.name, team.name)
        XCTAssertEqual(back.players, team.players)
        XCTAssertEqual(back.scheduledGames.map(\.id), team.scheduledGames.sorted { $0.date < $1.date }.map(\.id))
        XCTAssertEqual(back.lineupTemplates.first?.positionLocks.count, 2)
        XCTAssertEqual(back.gameLogs.first?.pitchCounts, team.gameLogs.first?.pitchCounts)
        XCTAssertEqual(back.gameLogs.first?.notes, "Good game")
        XCTAssertEqual(back.currentGameID, team.currentGameID)
        XCTAssertEqual(back.lineup.innings[0].assignments, team.lineup.innings[0].assignments)
        XCTAssertEqual(back.ckRecordName, team.ckRecordName, "local-only fields come from the local copy")
        XCTAssertEqual(back.updatedAt, team.updatedAt)
        XCTAssertEqual(TeamRowMapper.pitchingJSON(back.pitchingConfig), TeamRowMapper.pitchingJSON(team.pitchingConfig))
        XCTAssertEqual(try JSONValue.encoding(back.fairPlayConfig), try JSONValue.encoding(team.fairPlayConfig))
    }

    func testServerRowsWithLowerCaseIDsAndMicrosecondsCompareEqual() throws {
        let team = try richTeam()
        var slots = LineupSlots()
        let rows = TeamRowMapper.rows(from: team, slots: &slots).rows

        // What Postgres hands back: lower-case UUID strings inside jsonb and
        // pitch counts, and timestamps with sub-millisecond noise.
        var server = rows
        server.gameLogs = server.gameLogs.mapValues {
            var g = $0
            g.innings = g.innings.map { Dictionary(uniqueKeysWithValues: $0.map { ($0.key.lowercased(), $0.value) }) }
            g.playerSnapshot = g.playerSnapshot.map { var s = $0; s.id = s.id.lowercased(); return s }
            g.archivedAt = g.archivedAt.addingTimeInterval(0.000_2)
            return g
        }
        server.pitchCounts = server.pitchCounts.mapValues {
            Dictionary(uniqueKeysWithValues: $0.map { ($0.key.lowercased(), $0.value) })
        }
        server.team.createdAt = server.team.createdAt.addingTimeInterval(0.000_3)

        XCTAssertEqual(server.normalized(), rows)
    }

    // MARK: - Config JSON

    func testPitchingAgeLimitsAreAnObjectInTheDatabase() throws {
        let team = try sampleTeam()
        let json = TeamRowMapper.pitchingJSON(team.pitchingConfig)
        let limits = json.objectValue?["ageLimits"]?.objectValue
        XCTAssertNotNil(limits, "ageLimits must be {bracket: limits}, not Swift's flat array")
        XCTAssertEqual(limits?["7-8"]?.objectValue?["dailyMax"], .int(50))
    }

    /// Every rule off, as the web saves a pause.
    private let rulesOff = FairPlayConfig(noConsecutiveBench: false, minimumFieldingInnings: 0,
                                          minimumInfieldInnings: 0, minimumOutfieldInnings: 0)

    func testWebOnlyConfigKeysSurviveAnIOSSave() throws {
        var team = try sampleTeam()
        team.fairPlayConfig = rulesOff
        var slots = LineupSlots()
        var base = TeamRowMapper.rows(from: team, slots: &slots).rows
        guard case .object(var fp) = base.team.fairPlayConfig else { return XCTFail("not an object") }
        let paused = JSONValue.object(["minimumFieldingInnings": .int(4)])
        fp["pausedRules"] = paused
        base.team.fairPlayConfig = .object(fp)

        // Positions on the field aren't part of a pause, so changing one keeps it.
        team.fairPlayConfig.noPitcher = true
        let next = TeamRowMapper.rows(from: team, slots: &slots, base: base).rows
        XCTAssertEqual(next.team.fairPlayConfig.objectValue?["pausedRules"], paused)
        XCTAssertEqual(next.team.fairPlayConfig.objectValue?["noPitcher"], .bool(true))
    }

    func testTurningARuleOnEndsAWebPause() throws {
        var team = try sampleTeam()
        team.fairPlayConfig = rulesOff
        var slots = LineupSlots()
        var base = TeamRowMapper.rows(from: team, slots: &slots).rows
        guard case .object(var fp) = base.team.fairPlayConfig else { return XCTFail("not an object") }
        fp["pausedRules"] = .object(["minimumFieldingInnings": .int(4)])
        fp["someOtherWebKey"] = .bool(true)
        base.team.fairPlayConfig = .object(fp)

        team.fairPlayConfig.minimumFieldingInnings = 2
        let next = TeamRowMapper.rows(from: team, slots: &slots, base: base).rows
        let saved = try XCTUnwrap(next.team.fairPlayConfig.objectValue)
        XCTAssertNil(saved["pausedRules"], "the web would show the rules as paused and turn them off")
        XCTAssertEqual(saved["minimumFieldingInnings"], .int(2))
        XCTAssertEqual(saved["someOtherWebKey"], .bool(true))
        XCTAssertNotNil(TeamRowsDiff.changes(from: base, to: next).team, "the change is sent")
    }

    // MARK: Pausing on the iPhone

    /// Every rule at a value that isn't its default.
    private let customRules = FairPlayConfig(
        noPitcher: true, outfielderCount: 4, noConsecutiveBench: false, noConsecutivePosition: true,
        equalBenchTime: true, noRepeatPositions: true, minimumFieldingInnings: 3, minimumInfieldInnings: 2,
        minimumOutfieldInnings: 0, catcherToPitcherThreshold: 4, pitcherToCatcherThreshold: 1, leagueRuleset: .littleLeague)

    func testPausingTurnsRulesOffAndResumingRestoresThem() throws {
        let paused = customRules.paused()
        XCTAssertTrue(paused.isPaused)
        XCTAssertFalse(paused.hasRuleOn)
        XCTAssertTrue(paused.noPitcher, "positions on the field aren't part of a pause")
        XCTAssertEqual(paused.outfielderCount, 4)
        XCTAssertEqual(paused.leagueRuleset, .littleLeague)
        XCTAssertEqual(TeamRowMapper.fairPlayJSON(paused.paused()), TeamRowMapper.fairPlayJSON(paused),
                       "pausing twice doesn't lose the kept values")

        let resumed = paused.resumed()
        XCTAssertFalse(resumed.isPaused)
        XCTAssertEqual(TeamRowMapper.fairPlayJSON(resumed), TeamRowMapper.fairPlayJSON(customRules))
    }

    func testResetKeepsThePositionsOnTheField() {
        for config in [customRules, customRules.paused()] {
            let reset = config.resetToDefaults()
            let expected = FairPlayConfig(noPitcher: true, outfielderCount: 4, leagueRuleset: .littleLeague)
            XCTAssertEqual(TeamRowMapper.fairPlayJSON(reset), TeamRowMapper.fairPlayJSON(expected))
        }
    }

    func testPausingWithNoRulesOnKeepsNothing() {
        XCTAssertNil(rulesOff.paused().pausedRules)
        XCTAssertFalse(rulesOff.paused().isPaused)
    }

    func testARuleThatIsOnOutranksKeptValues() {
        var config = customRules.paused()
        config.minimumFieldingInnings = 1
        XCTAssertFalse(config.isPaused)
        XCTAssertEqual(config.resumed().minimumFieldingInnings, 1)
        XCTAssertFalse(config.resumed().equalBenchTime)
        XCTAssertNil(config.resumed().pausedRules)
    }

    func testAnIPhonePauseIsSentTheWayTheWebWritesIt() throws {
        var team = try sampleTeam()
        team.fairPlayConfig = customRules
        var slots = LineupSlots()
        let base = TeamRowMapper.rows(from: team, slots: &slots).rows

        team.fairPlayConfig = customRules.paused()
        let paused = TeamRowMapper.rows(from: team, slots: &slots, base: base).rows
        let saved = try XCTUnwrap(paused.team.fairPlayConfig.objectValue)
        XCTAssertEqual(saved["minimumFieldingInnings"], .int(0))
        XCTAssertEqual(saved["pausedRules"], .object([
            "noConsecutiveBench": .bool(false), "noConsecutivePosition": .bool(true),
            "equalBenchTime": .bool(true), "noRepeatPositions": .bool(true),
            "minimumFieldingInnings": .int(3), "minimumInfieldInnings": .int(2), "minimumOutfieldInnings": .int(0),
            "catcherToPitcherThreshold": .int(4), "pitcherToCatcherThreshold": .int(1),
        ]))
        XCTAssertNotNil(TeamRowsDiff.changes(from: base, to: paused).team, "the change is sent")

        // Another device reads it, turns the rules back on, and the key goes.
        var other = TeamRowMapper.team(from: paused, local: nil).team
        XCTAssertTrue(other.fairPlayConfig.isPaused)
        other.fairPlayConfig = other.fairPlayConfig.resumed()
        let resumed = TeamRowMapper.rows(from: other, slots: &slots, base: paused).rows
        XCTAssertEqual(resumed.team.fairPlayConfig, base.team.fairPlayConfig)
    }

    func testAPartialWebPauseResumesWithMissingRulesOff() throws {
        let json = Data(#"{"noConsecutiveBench":false,"minimumFieldingInnings":0,"minimumInfieldInnings":0,"minimumOutfieldInnings":0,"pausedRules":{"minimumFieldingInnings":4}}"#.utf8)
        let config = try JSONDecoder().decode(FairPlayConfig.self, from: json)
        XCTAssertTrue(config.isPaused)
        XCTAssertEqual(config.resumed().minimumFieldingInnings, 4)
        XCTAssertFalse(config.resumed().noConsecutiveBench)
        XCTAssertEqual(config.resumed().minimumInfieldInnings, 0)
    }

    func testUnreadablePausedRulesDontLoseTheConfig() throws {
        let config = try JSONDecoder().decode(FairPlayConfig.self,
                                              from: Data(#"{"noPitcher":true,"pausedRules":"oops"}"#.utf8))
        XCTAssertTrue(config.noPitcher)
        XCTAssertNil(config.pausedRules)
    }

    func testEveryPausableRuleCountsAsOn() {
        XCTAssertFalse(rulesOff.hasRuleOn)
        let turnOn: [(inout FairPlayConfig) -> Void] = [
            { $0.noConsecutiveBench = true }, { $0.noConsecutivePosition = true },
            { $0.equalBenchTime = true }, { $0.noRepeatPositions = true },
            { $0.minimumFieldingInnings = 1 }, { $0.minimumInfieldInnings = 1 }, { $0.minimumOutfieldInnings = 1 },
            { $0.catcherToPitcherThreshold = 1 }, { $0.pitcherToCatcherThreshold = 1 },
        ]
        for (i, change) in turnOn.enumerated() {
            var config = rulesOff
            change(&config)
            XCTAssertTrue(config.hasRuleOn, "rule \(i)")
        }
    }

    // MARK: - Lineups

    func testStaleStashCopyOfTheOpenGameIsIgnored() throws {
        var team = try sampleTeam()
        let game = try XCTUnwrap(team.scheduledGames.first)
        team.currentGameID = game.id
        team.lineup.opponent = "Live copy"
        team.gameLineups[game.id] = Lineup(opponent: "Stale copy")

        var slots = LineupSlots()
        let rows = TeamRowMapper.rows(from: team, slots: &slots).rows
        let forGame = rows.lineups.values.filter { $0.scheduledGameID == game.id }
        XCTAssertEqual(forGame.map(\.opponent), ["Live copy"], "one row per game, from the open lineup")
        XCTAssertEqual(rows.team.currentLineupID, slots.games[game.id])
    }

    func testSwitchingGamesKeepsEachGamesRowID() throws {
        var team = try sampleTeam()
        team.gameLineups = [:]
        let a = team.scheduledGames[0].id, b = team.scheduledGames[1].id
        team.currentGameID = a
        var slots = LineupSlots()
        _ = TeamRowMapper.rows(from: team, slots: &slots)
        let idA = try XCTUnwrap(slots.games[a])

        // What applyScheduledGame does: stash A, open B.
        team.gameLineups[a] = team.lineup
        team.lineup = Lineup(opponent: "B")
        team.currentGameID = b
        let rows = TeamRowMapper.rows(from: team, slots: &slots).rows

        XCTAssertEqual(slots.games[a], idA, "A's lineup is the same row after it's stashed")
        XCTAssertEqual(rows.lineups[idA]?.scheduledGameID, a)
        XCTAssertEqual(rows.team.currentLineupID, slots.games[b])
    }

    func testCellsAreCleanedLikeTheWebImport() throws {
        var team = try sampleTeam()
        team.currentGameID = nil
        team.gameLineups = [:]
        let p = team.players
        var inning = InningAssignment()
        inning.assignments = [p[0].id: .shortstop, p[1].id: .shortstop, UUID(): .pitcher, p[2].id: .bench]
        team.lineup = Lineup(battingOrder: [p[1].id, p[0].id], innings: [inning] + Array(repeating: InningAssignment(), count: 5))

        var slots = LineupSlots()
        let mapped = TeamRowMapper.rows(from: team, slots: &slots)
        let cells = mapped.rows.cells[slots.adhoc]?[0]
        XCTAssertEqual(cells, [p[1].id: "SS", p[2].id: "Bench"],
                       "earlier in the batting order keeps SS; the unknown player is dropped")
        XCTAssertEqual(mapped.notes.count, 2)
    }

    func testBlankLineupTakesTheTeamsGameLength() throws {
        var team = try sampleTeam()
        team.currentGameID = nil
        team.gameLineups = [:]
        team.gameInningCount = 6
        team.lineup = Lineup()   // 7 blank innings, as iOS seeds it
        var slots = LineupSlots()
        let rows = TeamRowMapper.rows(from: team, slots: &slots).rows
        XCTAssertEqual(rows.lineups[slots.adhoc]?.inningCount, 6)
    }

    func testLineupsIOSCantShowAreCarriedFromBase() throws {
        let team = try sampleTeam()
        var slots = LineupSlots()
        var base = TeamRowMapper.rows(from: team, slots: &slots).rows
        let webOnly = UUID()
        base.lineups[webOnly] = LineupRecord(
            id: webOnly, teamID: team.id, scheduledGameID: nil, gameDate: Date().roundedToMilliseconds,
            opponent: "web", inningCount: 6, battingOrder: [], absentPlayerIDs: [], status: "draft",
            lastFinalizedBy: nil, lastFinalizedAt: nil, defaultTemplateID: nil)

        let next = TeamRowMapper.rows(from: team, slots: &slots, base: base).rows
        XCTAssertEqual(next.lineups[webOnly], base.lineups[webOnly])
    }
}
