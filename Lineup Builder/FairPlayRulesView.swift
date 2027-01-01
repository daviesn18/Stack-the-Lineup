import SwiftUI

// MARK: - Fair Play Rules View
//
// Per-team fair play rule configuration. Accessed from TeamFormView (Edit Team sheet).
// Reads the current team's FairPlayConfig on appear, writes back on Save.
// Organised into four sections matching the FairPlayConfig property groups:
//   1. Position Restrictions  (noPitcher, noCatcher, outfielderCount)
//   2. Bench Rules            (noConsecutiveBench, equalBenchTime)
//   3. Fielding Minimums      (minimumFieldingInnings, minimumInfieldInnings, minimumOutfieldInnings)
//   4. Battery Restrictions   (catcherToPitcherThreshold, pitcherToCatcherThreshold)
//
// noConsecutivePosition is wired up in the model but kept off the UI for v2.4 —
// the validation and AutoFill engine work for it ships in a later pass.

struct FairPlayRulesView: View {
    @EnvironmentObject var store: LineupStore
    @Environment(\.dismiss) var dismiss

    let teamID: UUID
    /// Pushed inside Settings: saves as you go, with no Cancel or Save.
    var savesAsYouGo = false

    // Local working copy — only written back on Save. `config` holds the
    // coach's own values whether or not the rules are on, the same as the
    // web's settings draft; Save pauses them when `rulesEnabled` is off.
    @State private var config: FairPlayConfig = FairPlayConfig()
    @State private var rulesEnabled = true
    /// What's saved, so a visit that changes nothing saves nothing.
    @State private var loaded: FairPlayConfig?

    /// The team's game length: no minimum or threshold can be longer.
    private var gameInnings: Int {
        store.teams.first(where: { $0.id == teamID })?.gameInningCount ?? 9
    }

    /// The default rules for this team's game length, with its own positions.
    private var defaults: FairPlayConfig {
        config.resetToDefaults().limited(toInnings: gameInnings)
    }

    // MARK: - Body

    var body: some View {
        if savesAsYouGo {
            form
                .navigationTitle("Fair Play")
                .navigationBarTitleDisplayMode(.inline)
                .savesAsYouGo(edited, save: commit)
        } else {
            NavigationStack {
                form
                    .navigationTitle("Fair Play Rules")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { dismiss() }
                        }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Save") { save() }
                                .fontWeight(.semibold)
                        }
                    }
            }
        }
    }

    private var form: some View {
        Form {
            allRulesSection
            // In Settings the positions live on the Game format page.
            if !savesAsYouGo { positionRestrictionsSection }
            Group {
                benchRulesSection
                fieldingMinimumsSection
                batteryRestrictionsSection
                autoFillSection
            }
            .disabled(!rulesEnabled)
            .opacity(rulesEnabled ? 1 : 0.45)
            resetSection
        }
        .onAppear {
            if let team = store.teams.first(where: { $0.id == teamID }) {
                let saved = team.fairPlayConfig.limited(toInnings: team.gameInningCount)
                rulesEnabled = saved.hasRuleOn
                config = saved.resumed()
                loaded = edited
            }
        }
    }

    // MARK: - Sections

    private var allRulesSection: some View {
        Section {
            Toggle("Fair Play Rules Enabled", isOn: Binding(
                get: { rulesEnabled },
                set: { enabled in
                    withAnimation {
                        rulesEnabled = enabled
                        // Nothing kept to go back to: start from the defaults.
                        if enabled && !config.hasRuleOn { config = defaults }
                    }
                }
            ))
        } footer: {
            Text("Turn off to pause every rule below for this team. Your settings are kept for when you turn them back on.")
        }
    }

    private var positionRestrictionsSection: some View {
        Section {
            Toggle("No Pitcher", isOn: $config.noPitcher)
            Toggle("No Catcher", isOn: $config.noCatcher)

            Picker("Outfielders", selection: $config.outfielderCount) {
                Text("3 (LF / CF / RF)").tag(3)
                Text("4 (LF / LCF / RCF / RF)").tag(4)
            }
        } header: {
            Text("Position Restrictions")
        } footer: {
            Text("Restricted positions are removed from the field entirely. Auto-Fill will not assign them, and they won't appear as open slots.")
        }
    }

    private var benchRulesSection: some View {
        Section {
            Toggle("No Back-to-Back Bench", isOn: $config.noConsecutiveBench)
            Toggle("Equal Bench Time", isOn: $config.equalBenchTime)
        } header: {
            Text("Bench Rules")
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                if config.noConsecutiveBench {
                    Text("No player can sit bench two innings in a row.")
                }
                if config.equalBenchTime {
                    Text("No player sits bench twice until every player has sat once.")
                }
            }
        }
    }

    private var fieldingMinimumsSection: some View {
        Section {
            InningMinimumRow(
                label: "Min. Innings Fielding",
                value: $config.minimumFieldingInnings,
                range: 0...gameInnings,
                zeroLabel: "Off"
            )
            InningMinimumRow(
                label: "Min. Infield Innings",
                value: $config.minimumInfieldInnings,
                range: 0...gameInnings,
                zeroLabel: "Off"
            )
            InningMinimumRow(
                label: "Min. Outfield Innings",
                value: $config.minimumOutfieldInnings,
                range: 0...gameInnings,
                zeroLabel: "Off"
            )
        } header: {
            Text("Fielding Minimums")
        } footer: {
            Text("Set to Off to disable a minimum. Minimums can't be longer than your \(gameInnings)-inning game.")
        }
    }

    private var batteryRestrictionsSection: some View {
        Section {
            InningMinimumRow(
                label: "Catcher to Pitcher",
                value: $config.catcherToPitcherThreshold,
                range: 0...gameInnings,
                zeroLabel: "Off"
            )
            InningMinimumRow(
                label: "Pitcher to Catcher",
                value: $config.pitcherToCatcherThreshold,
                range: 0...gameInnings,
                zeroLabel: "Off"
            )
        } header: {
            Text("Battery Restrictions")
        } footer: {
            Text("Catcher to Pitcher: a player who caught this many innings cannot pitch. Pitcher to Catcher: a player who pitched this many innings cannot catch. Set to Off to disable.")
        }
    }

    private var autoFillSection: some View {
        Section {
            Toggle("No Repeat Positions", isOn: $config.noRepeatPositions)
        } header: {
            Text("Auto-Fill")
        } footer: {
            Text("When on, Auto-Fill tries to give each player a different field position every inning. If no fresh positions are available for a player, a repeat is allowed rather than leaving a slot unfilled.")
        }
    }

    private var resetSection: some View {
        Section {
            Button(role: .destructive) {
                withAnimation {
                    config = defaults
                    rulesEnabled = true
                }
            } label: {
                HStack {
                    Spacer()
                    Text("Reset to Defaults")
                    Spacer()
                }
            }
        } footer: {
            Text("Defaults: No Back-to-Back Bench on, \(Plural.innings(defaults.minimumFieldingInnings)) fielded minimum, 1 infield and 1 outfield minimum, all other rules off. Position restrictions stay as they are.")
        }
    }

    // MARK: - Save

    private var edited: FairPlayConfig { rulesEnabled ? config : config.paused() }

    private func save() {
        store.updateFairPlayConfig(edited, for: teamID)
        dismiss()
    }

    /// The edit so far. `loaded` is nil until the team has been read.
    private func commit() {
        guard let loaded, edited != loaded else { return }
        self.loaded = edited
        store.updateFairPlayConfig(edited, for: teamID)
    }
}

// MARK: - Inning Minimum Row
//
// Stepper-style row for Int values with a defined range.
// Displays "Off" when value == 0 (zeroLabel) instead of "0".

struct InningMinimumRow: View {
    let label: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    let zeroLabel: String

    var body: some View {
        HStack {
            Text(label)
            Spacer()
            HStack(spacing: 12) {
                Button {
                    if value > range.lowerBound { value -= 1 }
                } label: {
                    Image(systemName: "minus.circle.fill")
                        .foregroundColor(value > range.lowerBound ? .blue : .secondary)
                        .font(.title3)
                }
                .buttonStyle(.plain)

                Text(value == 0 ? zeroLabel : "\(value)")
                    .font(.body.monospacedDigit())
                    .foregroundColor(value == 0 ? .secondary : .primary)
                    .frame(minWidth: 28, alignment: .center)

                Button {
                    if value < range.upperBound { value += 1 }
                } label: {
                    Image(systemName: "plus.circle.fill")
                        .foregroundColor(value < range.upperBound ? .blue : .secondary)
                        .font(.title3)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.vertical, 2)
    }
}
