import XCTest
@testable import Lineup_Builder

// MARK: - AutoFill Engine Tests
//
// Verifies that AutoFillEngine correctly respects FairPlayConfig when
// building position assignments. Each test constructs a minimal scenario,
// runs fill, and asserts on the resulting AutoFillResult.
//
// API note: all public AutoFillEngine methods return AutoFillResult, not a
// tuple. Access the filled lineup via result.lineup, the count via
// result.filledCount, and unfilled diagnostics via result.unfilledSlots.

@MainActor
final class AutoFillEngineTests: XCTestCase {

    // MARK: - Helpers

    private func makePlayer(_ name: String) -> Player {
        Player(firstName: name, lastName: "Test", number: "0")
    }

    private func makeLineup(innings: Int = 1) -> Lineup {
        Lineup(innings: Array(repeating: InningAssignment(), count: innings))
    }

    /// Returns the FieldPosition assigned to the player in a given inning, or nil.
    private func position(for player: Player, inning: Int, in lineup: Lineup) -> FieldPosition? {
        lineup.innings[inning].position(for: player)
    }

    // MARK: - noPitcher

    func testNoPitcherConfigNeverFillsPitcher() {
        var config = FairPlayConfig()
        config.noPitcher = true

        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: config)

        for player in players {
            let pos = position(for: player, inning: 0, in: fill.lineup)
            XCTAssertNotEqual(pos, .pitcher, "\(player.firstName) should not be assigned pitcher when noPitcher is true")
        }
    }

    func testDefaultConfigMayFillPitcher() {
        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: FairPlayConfig())

        let hasPitcher = players.contains { position(for: $0, inning: 0, in: fill.lineup) == .pitcher }
        XCTAssertTrue(hasPitcher, "Default config should fill pitcher slot")
    }

    // MARK: - noCatcher

    func testNoCatcherConfigNeverFillsCatcher() {
        var config = FairPlayConfig()
        config.noCatcher = true

        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: config)

        for player in players {
            let pos = position(for: player, inning: 0, in: fill.lineup)
            XCTAssertNotEqual(pos, .catcher, "\(player.firstName) should not be assigned catcher when noCatcher is true")
        }
    }

    // MARK: - outfielderCount

    func testThreeOFConfigNeverFillsLCForRCF() {
        let config = FairPlayConfig() // outfielderCount defaults to 3
        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: config)

        for player in players {
            let pos = position(for: player, inning: 0, in: fill.lineup)
            XCTAssertNotEqual(pos, .leftCenterField, "LCF should not be filled with 3-OF config")
            XCTAssertNotEqual(pos, .rightCenterField, "RCF should not be filled with 3-OF config")
        }
    }

    func testFourOFConfigFillsLCFandRCFNotCF() {
        var config = FairPlayConfig()
        config.outfielderCount = 4

        // 10 players to fill all 10 field slots (6 IF + LF + LCF + RCF + RF)
        let players = (1...10).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: config)

        let allPositions = players.compactMap { position(for: $0, inning: 0, in: fill.lineup) }
        XCTAssertTrue(allPositions.contains(.leftCenterField), "LCF should be filled with 4-OF config")
        XCTAssertTrue(allPositions.contains(.rightCenterField), "RCF should be filled with 4-OF config")
        XCTAssertFalse(allPositions.contains(.centerField), "CF should not be filled with 4-OF config")
    }

    func testFourOFConfigProducesCorrectFieldSlotCount() {
        var config = FairPlayConfig()
        config.outfielderCount = 4

        let players = (1...10).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: config)

        let fieldAssignments = players.filter {
            guard let pos = position(for: $0, inning: 0, in: fill.lineup) else { return false }
            return !pos.isBench
        }
        XCTAssertEqual(fieldAssignments.count, 10)
        XCTAssertEqual(fill.filledCount, 10)
    }

    // MARK: - Combined restrictions

    func testNoPitcherAndNoCatcherBothRespected() {
        var config = FairPlayConfig()
        config.noPitcher = true
        config.noCatcher = true

        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: config)

        for player in players {
            let pos = position(for: player, inning: 0, in: fill.lineup)
            XCTAssertNotEqual(pos, .pitcher)
            XCTAssertNotEqual(pos, .catcher)
        }
    }

    // MARK: - Pre-existing assignments not overwritten

    func testExistingAssignmentNotOverwritten() {
        let pitcher = makePlayer("Ace")
        var lineup = makeLineup()
        lineup.innings[0].assign(player: pitcher, position: .pitcher)

        let allPlayers = [pitcher] + (1...8).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: lineup, players: allPlayers, config: FairPlayConfig())

        XCTAssertEqual(position(for: pitcher, inning: 0, in: fill.lineup), .pitcher,
                       "Pre-assigned pitcher should remain pitcher after AutoFill")
    }

    // MARK: - fillInnings (multi-inning)

    func testFillInningsRespectsConfigAcrossAllInnings() {
        var config = FairPlayConfig()
        config.noPitcher = true

        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInnings(through: 3, in: makeLineup(innings: 4), players: players, config: config)

        for inningIdx in 0..<4 {
            for player in players {
                let pos = position(for: player, inning: inningIdx, in: fill.lineup)
                XCTAssertNotEqual(pos, .pitcher,
                                  "Pitcher should never be assigned in inning \(inningIdx + 1) when noPitcher is true")
            }
        }
    }

    // MARK: - fillGame

    func testFillGameRespectsConfig() {
        var config = FairPlayConfig()
        config.noCatcher = true

        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillGame(in: makeLineup(innings: 6), players: players, config: config)

        for inningIdx in 0..<6 {
            for player in players {
                let pos = position(for: player, inning: inningIdx, in: fill.lineup)
                XCTAssertNotEqual(pos, .catcher,
                                  "Catcher should never be assigned in any inning when noCatcher is true")
            }
        }
    }

    // MARK: - Default config fills all nine positions

    func testDefaultConfigFillsAllNinePositions() {
        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: FairPlayConfig())

        XCTAssertEqual(fill.filledCount, 9, "9 players with default config should fill exactly 9 slots")
        for player in players {
            XCTAssertNotNil(position(for: player, inning: 0, in: fill.lineup),
                            "\(player.firstName) should have a position assigned")
        }
    }

    // MARK: - AutoFillResult: unfilledSlots

    func testAutoFillResultHasNoUnfilledSlotsWithFullRoster() {
        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: FairPlayConfig())

        XCTAssertFalse(fill.hasUnfilledSlots,
                       "Full 9-player roster with default config should have no unfilled slots")
        XCTAssertTrue(fill.unfilledSlots.isEmpty)
    }

    func testAutoFillResultReportsRosterTooSmallWhenPlayersInsufficient() {
        // 5 players cannot cover all 9 field positions — 4 slots remain unfilled
        let players = (1...5).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: FairPlayConfig())

        XCTAssertTrue(fill.hasUnfilledSlots, "5 players cannot fill 9 field slots")
        XCTAssertEqual(fill.unfilledSlots.count, 4, "9 slots - 5 players = 4 unfilled")
        let rosterSmallSlots = fill.unfilledSlots.filter { $0.reason == .rosterTooSmall }
        XCTAssertFalse(rosterSmallSlots.isEmpty,
                       "Unfilled slots should be attributed to .rosterTooSmall")
    }

    func testAutoFillResultReportsNeverPreferencesWhenAllPitcherNever() {
        // All 9 players have .pitcher set to .never — pitcher slot should be unfilled
        // with reason .neverPreferences, not .rosterTooSmall.
        var config = FairPlayConfig()
        config.noPitcher = false

        let players = (1...9).map { makePlayer("P\($0)") }
        let preferences: [UUID: [FieldPosition: PositionPreferenceTier]] = Dictionary(
            uniqueKeysWithValues: players.map { ($0.id, [FieldPosition.pitcher: PositionPreferenceTier.never]) }
        )

        let fill = AutoFillEngine.fillInning(
            0, in: makeLineup(), players: players,
            preferences: preferences, config: config
        )

        XCTAssertTrue(fill.hasUnfilledSlots,
                      "Pitcher should be unfilled when all players have it set to Never")
        let pitcherSlot = fill.unfilledSlots.first { $0.position == .pitcher }
        XCTAssertNotNil(pitcherSlot)
        XCTAssertEqual(pitcherSlot?.reason, .neverPreferences)
    }

    func testAutoFillResultUnfilledSlotInningIndexIsCorrect() {
        // Filling inning 2 specifically — every unfilled slot must reference inningIndex 2
        let players = (1...4).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(2, in: makeLineup(innings: 3), players: players, config: FairPlayConfig())

        for slot in fill.unfilledSlots {
            XCTAssertEqual(slot.inningIndex, 2, "Unfilled slot should reference inning index 2")
        }
    }

    func testAutoFillResultFillInningsAggregatesUnfilledAcrossAllInnings() {
        // 4 players, 3 innings, 9 slots per inning -> 5 unfilled per inning -> 15 total
        let players = (1...4).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInnings(
            through: 2, in: makeLineup(innings: 3), players: players, config: FairPlayConfig()
        )

        XCTAssertEqual(fill.unfilledSlots.count, 15, "5 unfilled slots x 3 innings = 15 total")
    }

    // MARK: - AutoFillResult: incompleteMessage

    func testIncompleteMessageIsNilWhenAllSlotsFilled() {
        let players = (1...9).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: FairPlayConfig())

        XCTAssertNil(fill.incompleteMessage(multiInning: false),
                     "incompleteMessage should be nil when all slots are filled")
    }

    func testIncompleteMessageIsNonNilWhenSlotsAreUnfilled() {
        let players = (1...4).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, config: FairPlayConfig())

        XCTAssertNotNil(fill.incompleteMessage(multiInning: false),
                        "incompleteMessage should return a string when slots are unfilled")
    }

    func testIncompleteMessageMultiInningIncludesInningNumbers() {
        // In multi-inning mode the message should mention inning numbers
        let players = (1...4).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInnings(
            through: 1, in: makeLineup(innings: 2), players: players, config: FairPlayConfig()
        )

        let message = fill.incompleteMessage(multiInning: true)
        XCTAssertNotNil(message)
        // The multi-inning format embeds inning numbers — look for "Inning" in the output
        XCTAssertTrue(message?.contains("Inning") == true,
                      "Multi-inning message should reference specific inning numbers")
    }

    // MARK: - Swap Pass
    //
    // A spot nobody still waiting may play is covered by moving a fielder this
    // fill placed. Fills shuffle, so each case runs many times. Mirrored by
    // web/src/core/__tests__/autofillSwap.test.ts.

    /// Ten players. Only the first may pitch, and they'd rather play short.
    private func oneArmRoster() -> (players: [Player], preferences: [UUID: [FieldPosition: PositionPreferenceTier]]) {
        let players = (0..<10).map { makePlayer("P\($0)") }
        var preferences: [UUID: [FieldPosition: PositionPreferenceTier]] = [:]
        for player in players { preferences[player.id] = [.pitcher: .never] }
        preferences[players[0].id] = [.shortstop: .strength, .pitcher: .capable]
        return (players, preferences)
    }

    func testSwapMovesOnlyPitcherToTheMoundEveryInning() {
        let (players, preferences) = oneArmRoster()
        for _ in 0..<200 {
            let fill = AutoFillEngine.fillGame(in: makeLineup(innings: 3), players: players, preferences: preferences)
            XCTAssertFalse(fill.hasUnfilledSlots)
            for inning in 0..<3 {
                XCTAssertEqual(position(for: players[0], inning: inning, in: fill.lineup), .pitcher)
            }
        }
    }

    func testSwapCoversPositionsOtherThanPitcher() {
        let players = (0..<10).map { makePlayer("P\($0)") }
        var preferences: [UUID: [FieldPosition: PositionPreferenceTier]] = [:]
        for player in players { preferences[player.id] = [.catcher: .never] }
        preferences[players[0].id] = [.shortstop: .strength, .catcher: .capable]
        for _ in 0..<200 {
            let fill = AutoFillEngine.fillInning(0, in: makeLineup(), players: players, preferences: preferences)
            XCTAssertFalse(fill.hasUnfilledSlots)
            XCTAssertEqual(position(for: players[0], inning: 0, in: fill.lineup), .catcher)
        }
    }

    func testSwapLeavesCoachSetPlayerAloneAndExplainsTheGap() {
        let (players, preferences) = oneArmRoster()
        var lineup = makeLineup()
        lineup.innings[0].assign(player: players[0], position: .shortstop)
        for _ in 0..<200 {
            let fill = AutoFillEngine.fillInning(0, in: lineup, players: players, preferences: preferences)
            XCTAssertEqual(position(for: players[0], inning: 0, in: fill.lineup), .shortstop)
            XCTAssertEqual(fill.unfilledSlots.map(\.position), [.pitcher])
            XCTAssertEqual(fill.unfilledSlots.first?.reason, .playersNeededElsewhere)
            let message = fill.incompleteMessage(multiInning: false) ?? ""
            XCTAssertTrue(message.contains("needed at other positions"), message)
            XCTAssertFalse(message.contains("Not enough active players"), message)
        }
    }

    func testSwapHonorsAssignAndBenchInstructions() {
        let (players, preferences) = oneArmRoster()
        for (target, expected) in [(AutoFillConstraintTarget.position(.shortstop), FieldPosition.shortstop), (.bench, .bench)] {
            let constraints = AutoFillConstraintSet(playerConstraints: [
                AutoFillPlayerConstraint(playerID: players[0].id, target: target, inningRange: 0...0, intent: .assign)
            ])
            for _ in 0..<200 {
                let fill = AutoFillEngine.fillInning(
                    0, in: makeLineup(), players: players, preferences: preferences, constraints: constraints)
                XCTAssertEqual(position(for: players[0], inning: 0, in: fill.lineup), expected)
                XCTAssertEqual(fill.unfilledSlots.map(\.position), [.pitcher])
            }
        }
    }

    func testTenPlayerGameFillsEverySpotWithoutBreakingARule() {
        let players = (0..<10).map { makePlayer("P\($0)") }
        let tiers: [[FieldPosition: PositionPreferenceTier]] = [
            [.pitcher: .strength, .secondBase: .capable, .catcher: .never], [.thirdBase: .strength, .shortstop: .strength],
            [.catcher: .strength, .rightField: .never, .pitcher: .emergency],
            [.leftField: .strength, .catcher: .never, .pitcher: .never],
            [.firstBase: .strength, .pitcher: .capable], [.secondBase: .strength], [.centerField: .strength],
            [.pitcher: .strength, .shortstop: .capable], [.thirdBase: .strength], [.rightField: .strength],
        ]
        let preferences = Dictionary(uniqueKeysWithValues: zip(players.map(\.id), tiers))
        for _ in 0..<200 {
            let fill = AutoFillEngine.fillGame(in: makeLineup(innings: 7), players: players, preferences: preferences)
            XCTAssertFalse(fill.hasUnfilledSlots)
            for inning in fill.lineup.innings {
                let field = inning.assignments.values.filter { !$0.isNonFielding }
                XCTAssertEqual(field.count, 9)
                XCTAssertEqual(Set(field).count, 9, "No position may be held twice")
            }
            for player in players {
                let row = (0..<7).compactMap { position(for: player, inning: $0, in: fill.lineup) }
                XCTAssertFalse(row.contains { preferences[player.id]?[$0] == .never })
                XCTAssertFalse(zip(row, row.dropFirst()).contains { $0 == .bench && $1 == .bench })
                if let first = row.firstIndex(of: .pitcher), let last = row.lastIndex(of: .pitcher) {
                    XCTAssertTrue(row[first...last].allSatisfy { $0 == .pitcher || $0 == .bench }, "No mound re-entry")
                }
            }
        }
    }

    // MARK: - Bench Pairing (patternRules.benchInConsecutivePairs)
    //
    // The rule a coach asked for that nothing in the app could express: once a
    // player sits, they sit the next inning too. It's the deliberate inverse of
    // the engine's usual back-to-back-bench avoidance, activated per fill via a
    // pattern rule (in production, set by the natural-language parser).

    private func benched(_ player: Player, inning: Int, in lineup: Lineup) -> Bool {
        position(for: player, inning: inning, in: lineup) == .bench
    }

    private var pairingConstraints: AutoFillConstraintSet {
        AutoFillConstraintSet(
            playerConstraints: [],
            patternRules: AutoFillPatternRules(benchInConsecutivePairs: true)
        )
    }

    /// With 10 players and 9 field slots, exactly one player sits each inning.
    /// Under bench pairing, whoever sat inning 1 must also sit inning 2.
    func testBenchPairingHoldsSitterForASecondInning() {
        let players = (1...10).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInnings(
            through: 1, in: makeLineup(innings: 2), players: players,
            constraints: pairingConstraints
        )

        let sittersInning0 = players.filter { benched($0, inning: 0, in: fill.lineup) }
        XCTAssertEqual(sittersInning0.count, 1, "Exactly one of 10 players should sit with 9 field slots")
        for sitter in sittersInning0 {
            XCTAssertTrue(benched(sitter, inning: 1, in: fill.lineup),
                          "\(sitter.firstName) sat inning 1 and must sit inning 2 under bench pairing")
        }
    }

    /// The contrast case: default (no pattern rule) actively AVOIDS back-to-back
    /// bench, so the inning-1 sitter is pulled straight back onto the field in
    /// inning 2. This is exactly the behavior bench pairing inverts.
    func testDefaultAvoidsBackToBackBench() {
        let players = (1...10).map { makePlayer("P\($0)") }
        let fill = AutoFillEngine.fillInnings(
            through: 1, in: makeLineup(innings: 2), players: players
        )

        let sittersInning0 = players.filter { benched($0, inning: 0, in: fill.lineup) }
        XCTAssertEqual(sittersInning0.count, 1)
        for sitter in sittersInning0 {
            XCTAssertFalse(benched(sitter, inning: 1, in: fill.lineup),
                           "Default fill should not bench \(sitter.firstName) two innings in a row")
        }
    }

    /// The obligation is exactly one extra inning: a player who has already sat
    /// two in a row is released rather than held for a third. Over a full game
    /// every bench run should therefore be a clean pair (except one that starts
    /// on the final inning, which can't be completed).
    func testBenchPairingReleasesAfterTwoInnings() {
        let players = (1...10).map { makePlayer("P\($0)") }
        let innings = 6
        let fill = AutoFillEngine.fillGame(
            in: makeLineup(innings: innings), players: players,
            constraints: pairingConstraints
        )

        for player in players {
            var i = 0
            while i < innings {
                guard benched(player, inning: i, in: fill.lineup) else { i += 1; continue }
                // Measure the length of this consecutive bench run.
                var runEnd = i
                while runEnd + 1 < innings && benched(player, inning: runEnd + 1, in: fill.lineup) {
                    runEnd += 1
                }
                let runLength = runEnd - i + 1
                // A run that starts before the last inning must be a pair (or a
                // completed pair; never an isolated single). A run beginning on
                // the final inning can't be paired and is allowed to be length 1.
                if i < innings - 1 {
                    XCTAssertEqual(runLength, 2,
                        "\(player.firstName)'s bench run starting at inning \(i + 1) should be a clean pair, was \(runLength)")
                }
                i = runEnd + 1
            }
        }
    }

    /// Soft, not hard: pairing never manufactures an empty field slot. Two
    /// players are forced onto the bench in inning 1 via explicit constraints,
    /// so both are mid-pair in inning 2 — but with only one surplus player, the
    /// engine may complete only one pair and must still field all nine spots.
    func testBenchPairingIsSoftAndKeepsAFullField() {
        let players = (1...10).map { makePlayer("P\($0)") }
        let benchTwo = [players[0], players[1]].map {
            AutoFillPlayerConstraint(
                playerID: $0.id, target: .bench, inningRange: 0...0, intent: .assign
            )
        }
        let constraints = AutoFillConstraintSet(
            playerConstraints: benchTwo,
            patternRules: AutoFillPatternRules(benchInConsecutivePairs: true)
        )

        let fill = AutoFillEngine.fillInnings(
            through: 1, in: makeLineup(innings: 2), players: players,
            constraints: constraints
        )

        // Inning 2 (index 1): both players[0] and players[1] are mid-pair, but
        // holding both would leave a field slot open. The guard caps the held
        // count so all nine field positions stay filled.
        let inning1Unfilled = fill.unfilledSlots.filter { $0.inningIndex == 1 }
        XCTAssertTrue(inning1Unfilled.isEmpty,
                      "Bench pairing must not leave a field slot unfilled: \(inning1Unfilled.map { $0.position.rawValue })")
        let sittersInning1 = players.filter { benched($0, inning: 1, in: fill.lineup) }
        XCTAssertEqual(sittersInning1.count, 1,
                       "With one surplus player only one pair can be completed in inning 2")
    }

    // MARK: - No-Back-to-Back-Bench Toggle (config.noConsecutiveBench)
    //
    // Previously this Fair Play toggle only drove the warning badge — the
    // engine avoided back-to-back bench regardless of it. It now actually
    // gates the field-queue front-loading that does the avoiding, so turning
    // the rule off lets a player sit two innings running.

    /// Counts how many times any player is benched in two consecutive innings
    /// across the whole lineup.
    private func backToBackBenchCount(_ lineup: Lineup, players: [Player]) -> Int {
        var count = 0
        for player in players {
            for inning in 1..<lineup.innings.count
            where benched(player, inning: inning - 1, in: lineup)
                && benched(player, inning: inning, in: lineup) {
                count += 1
            }
        }
        return count
    }

    /// One comparison proves both halves of the fix: with the rule ON the
    /// engine never benches a player two innings running (it's always
    /// avoidable at 12 players / 9 slots), and with the rule OFF back-to-back
    /// bench is permitted and does occur. Run many times because field/bench
    /// selection is shuffled — the ON invariant must hold on every trial, and
    /// the OFF case need only surface across the batch.
    func testNoConsecutiveBenchToggleGatesBackToBack() {
        let players = (1...12).map { makePlayer("P\($0)") }
        let innings = 6

        var onConfig = FairPlayConfig()
        onConfig.noConsecutiveBench = true
        var offConfig = FairPlayConfig()
        offConfig.noConsecutiveBench = false

        var onTotal = 0
        var offTotal = 0
        for _ in 0..<60 {
            let on = AutoFillEngine.fillGame(
                in: makeLineup(innings: innings), players: players, config: onConfig
            )
            onTotal += backToBackBenchCount(on.lineup, players: players)

            let off = AutoFillEngine.fillGame(
                in: makeLineup(innings: innings), players: players, config: offConfig
            )
            offTotal += backToBackBenchCount(off.lineup, players: players)
        }

        XCTAssertEqual(onTotal, 0,
            "With No Back-to-Back Bench on, the engine should never sit a player two innings running when it's avoidable")
        XCTAssertGreaterThan(offTotal, 0,
            "With the rule off, back-to-back bench should be permitted and occur at least sometimes")
    }

    // MARK: - Equal Bench Time Toggle (config.equalBenchTime)
    //
    // Another Fair Play toggle that used to be warning-only. It now gates an
    // outer sort on the field queue: whoever's left for the bench is always
    // drawn from the players who've sat the fewest, so nobody sits twice before
    // everyone has sat once.

    private func benchCount(_ player: Player, in lineup: Lineup) -> Int {
        (0..<lineup.innings.count).filter { benched(player, inning: $0, in: lineup) }.count
    }

    /// Widest gap between any two players' total bench innings. Equal bench time
    /// keeps this to at most 1.
    private func benchSpread(_ lineup: Lineup, players: [Player]) -> Int {
        let counts = players.map { benchCount($0, in: lineup) }
        return (counts.max() ?? 0) - (counts.min() ?? 0)
    }

    /// With the rule on, bench counts stay within 1 of each other on every
    /// trial (nobody sits twice before all have sat once). With it off, an
    /// uneven spread of 2+ is permitted and shows up across the batch. Run
    /// repeatedly because selection is shuffled.
    func testEqualBenchTimeToggleGatesBenchBalance() {
        let players = (1...10).map { makePlayer("P\($0)") }
        let innings = 8

        var onConfig = FairPlayConfig()
        onConfig.equalBenchTime = true
        let offConfig = FairPlayConfig() // equalBenchTime defaults false

        var offSawImbalance = false
        for _ in 0..<80 {
            let on = AutoFillEngine.fillGame(
                in: makeLineup(innings: innings), players: players, config: onConfig
            )
            XCTAssertLessThanOrEqual(benchSpread(on.lineup, players: players), 1,
                "Equal bench time must not let anyone sit twice before everyone has sat once")

            let off = AutoFillEngine.fillGame(
                in: makeLineup(innings: innings), players: players, config: offConfig
            )
            if benchSpread(off.lineup, players: players) >= 2 { offSawImbalance = true }
        }

        XCTAssertTrue(offSawImbalance,
            "With equal bench time off, an uneven bench spread (2+) should be possible")
    }

    // MARK: - Forced bench vs. pitcher force-fill
    //
    // A forced-bench player (a coach's explicit "bench X", or a bench-pairing
    // mid-pair sit) reads as position==nil until the bench queue runs, so the
    // pitcher force-fill pass — which fills an otherwise-empty mound — must not
    // quietly pull them onto it and override the instruction.

    func testExplicitBenchIsNotOverriddenByPitcherForceFill() {
        // Eight players who can play anywhere EXCEPT pitcher, plus one pitcher-
        // eligible player (X). With X the only one who could pitch, the
        // force-fill pass is the only thing that could fill the mound. Note the
        // engine reads eligibility from the `preferences` argument, not from
        // Player.positionPreferences, so the Never tags must be passed there.
        let others = (1...8).map { makePlayer("O\($0)") }
        let x = makePlayer("X") // untagged for pitcher → pitcher-eligible
        let players = others + [x]
        let preferences = Dictionary(uniqueKeysWithValues:
            others.map { ($0.id, [FieldPosition.pitcher: PositionPreferenceTier.never]) })

        let constraints = AutoFillConstraintSet(playerConstraints: [
            AutoFillPlayerConstraint(playerID: x.id, target: .bench, inningRange: 0...0, intent: .assign)
        ])

        let fill = AutoFillEngine.fillInning(
            0, in: makeLineup(), players: players, preferences: preferences, constraints: constraints
        )

        XCTAssertEqual(position(for: x, inning: 0, in: fill.lineup), .bench,
            "An explicitly benched, pitcher-eligible player must stay benched, not be pulled to the mound by force-fill")
        XCTAssertTrue(fill.unfilledSlots.contains { $0.position == .pitcher },
            "Pitcher should be left unfilled rather than overriding the bench instruction")
    }
    // MARK: - Pitch rest is a hard rule
    //
    // A pitcher the pitch count rules bar (owes rest days, or has no league
    // age) must never be auto-placed at P, whichever pass would place them.

    /// Pitching rules on with the Little League preset.
    private func pitchingRules() -> PitchingConfig {
        var pc = PitchingConfig(rulesEnabled: true)
        pc.applyLittleLeaguePreset()
        return pc
    }

    /// A log the day before `gameDate` where `player` threw `pitches`.
    private func pitchLog(_ player: Player, pitches: Int, dayBefore gameDate: Date) -> GameLog {
        GameLog(
            gameDate: Calendar.current.date(byAdding: .day, value: -1, to: gameDate)!,
            opponent: "Eagles",
            inningsPlayed: 6,
            battingOrder: [player.id],
            innings: [],
            playerSnapshot: [PlayerSnapshot(from: player)],
            pitchCounts: [player.id.uuidString: pitches]
        )
    }

    /// Eight players tagged Never for pitcher plus the given pitcher-eligible
    /// players, with the Never tags in the preferences argument the engine reads.
    private func rosterWithPitchers(_ pitchers: [Player]) -> (players: [Player], prefs: [UUID: [FieldPosition: PositionPreferenceTier]]) {
        let others = (1...8).map { Player(firstName: "O\($0)", lastName: "Test", number: "0", leagueAge: 10) }
        let prefs = Dictionary(uniqueKeysWithValues:
            others.map { ($0.id, [FieldPosition.pitcher: PositionPreferenceTier.never]) })
        return (others + pitchers, prefs)
    }

    func testRestingPitcherIsNeverAutoAssigned() {
        let lineup = makeLineup(innings: 6)
        // 60 pitches yesterday at league age 10 owes 3 rest days.
        let resting = Player(firstName: "Rest", lastName: "Test", number: "0", leagueAge: 10)
        let fresh = Player(firstName: "Fresh", lastName: "Test", number: "0", leagueAge: 10)
        let (players, prefs) = rosterWithPitchers([resting, fresh])

        for _ in 0..<50 {
            let fill = AutoFillEngine.fillGame(
                in: lineup, players: players, preferences: prefs,
                pitchingConfig: pitchingRules(),
                gameLogs: [pitchLog(resting, pitches: 60, dayBefore: lineup.gameDate)]
            )
            for inning in 0..<6 {
                XCTAssertNotEqual(position(for: resting, inning: inning, in: fill.lineup), .pitcher,
                    "A pitcher who owes rest days must never be auto-assigned P")
            }
        }
    }

    func testUnknownAgePitcherIsNeverAutoAssigned() {
        let noAge = Player(firstName: "NoAge", lastName: "Test", number: "0")
        let fresh = Player(firstName: "Fresh", lastName: "Test", number: "0", leagueAge: 10)
        let (players, prefs) = rosterWithPitchers([noAge, fresh])

        for _ in 0..<50 {
            let fill = AutoFillEngine.fillGame(
                in: makeLineup(innings: 6), players: players, preferences: prefs,
                pitchingConfig: pitchingRules()
            )
            for inning in 0..<6 {
                XCTAssertNotEqual(position(for: noAge, inning: inning, in: fill.lineup), .pitcher,
                    "With pitching rules on, a player with no league age is blocked, matching the grid")
            }
        }
    }

    func testAllPitchersRestingReportsPitchersResting() {
        let lineup = makeLineup()
        let resting = Player(firstName: "Rest", lastName: "Test", number: "0", leagueAge: 10)
        let (players, prefs) = rosterWithPitchers([resting])

        let fill = AutoFillEngine.fillInning(
            0, in: lineup, players: players, preferences: prefs,
            pitchingConfig: pitchingRules(),
            gameLogs: [pitchLog(resting, pitches: 60, dayBefore: lineup.gameDate)]
        )

        XCTAssertNotEqual(position(for: resting, inning: 0, in: fill.lineup), .pitcher)
        XCTAssertEqual(fill.unfilledSlots.first { $0.position == .pitcher }?.reason, .pitchersResting)
        XCTAssertTrue(fill.incompleteMessage(multiInning: false)?.contains("rest days") == true)
    }

    func testRestIsMeasuredFromGameDateNotToday() {
        // Threw 60 pitches ten days before today (long rested by today), but
        // the lineup is for a game the day after that outing. On game day he
        // still owes rest, so Auto-Fill must hold him off the mound.
        let tenDaysAgo = Calendar.current.date(byAdding: .day, value: -10, to: Date())!
        var lineup = makeLineup()
        lineup.gameDate = Calendar.current.date(byAdding: .day, value: 1, to: tenDaysAgo)!
        let resting = Player(firstName: "Rest", lastName: "Test", number: "0", leagueAge: 10)
        let (players, prefs) = rosterWithPitchers([resting])

        let fill = AutoFillEngine.fillInning(
            0, in: lineup, players: players, preferences: prefs,
            pitchingConfig: pitchingRules(),
            gameLogs: [pitchLog(resting, pitches: 60, dayBefore: lineup.gameDate)]
        )

        XCTAssertNotEqual(position(for: resting, inning: 0, in: fill.lineup), .pitcher,
            "Rest must be checked against the lineup's game date, not today")
    }

    func testExplicitAssignOfRestingPitcherIsRejected() {
        let lineup = makeLineup()
        let resting = Player(firstName: "Rest", lastName: "Test", number: "0", leagueAge: 10)
        let (players, prefs) = rosterWithPitchers([resting])
        let constraints = AutoFillConstraintSet(playerConstraints: [
            AutoFillPlayerConstraint(playerID: resting.id, target: .position(.pitcher), inningRange: 0...0, intent: .assign)
        ])

        let fill = AutoFillEngine.fillInning(
            0, in: lineup, players: players, preferences: prefs,
            pitchingConfig: pitchingRules(),
            gameLogs: [pitchLog(resting, pitches: 60, dayBefore: lineup.gameDate)],
            constraints: constraints
        )

        XCTAssertNotEqual(position(for: resting, inning: 0, in: fill.lineup), .pitcher)
        XCTAssertTrue(fill.constraintRejections.contains { $0.playerID == resting.id },
            "An explicit \"X pitches\" for a resting pitcher is rejected, not honored")
    }

    // MARK: - Zone avoids hold in the pitcher force-fill

    func testInfieldAvoidKeepsOnlyPitcherOffTheMound() {
        // Eli is the only pitcher-eligible player and was told to stay out of
        // the infield. The force-fill must leave P open rather than put him there.
        let eli = makePlayer("Eli")
        let (players, prefs) = rosterWithPitchers([eli])
        let constraints = AutoFillConstraintSet(playerConstraints: [
            AutoFillPlayerConstraint(playerID: eli.id, target: .infield, inningRange: 0...0, intent: .avoid)
        ])

        for _ in 0..<50 {
            let fill = AutoFillEngine.fillInning(
                0, in: makeLineup(), players: players, preferences: prefs, constraints: constraints
            )
            let eliPos = position(for: eli, inning: 0, in: fill.lineup)
            XCTAssertNotEqual(eliPos, .pitcher, "An infield avoid must also keep the player off the mound")
            XCTAssertFalse(eliPos?.isInfield == true, "The infield avoid is kept")
            XCTAssertEqual(fill.unfilledSlots.first { $0.position == .pitcher }?.reason, .avoidInstructions)
        }
    }
}
