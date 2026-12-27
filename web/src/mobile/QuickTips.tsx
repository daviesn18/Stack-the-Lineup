// Android: Quick Tips, from Settings. The iPhone's tips (WelcomeView.swift,
// AppPage), less the ones about things Android doesn't have yet, and worded
// for where things are here. Add a tip when its feature arrives.

import { View } from 'react-native';

import { usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

import { Form, Line, Section, TierPill } from './parts';

const TIPS: [tab: string, tips: string[]][] = [
  ['Players', [
    'Add players one at a time, paste a list of names, or import a GameChanger CSV.',
    'Tag each player\'s positions Strength, Capable, Emergency or Never. Auto-Fill works down that list and never assigns Never.',
    'Tap your team name to set its name, color and game length. The name and color print on every PDF.',
    'Fair play and pitching rules are in team settings, and each team has its own. Your rec team and travel team can run different rules.',
    'Coaches sends your assistants an invite link. They can build positions, and you finalize.',
    'Export team file, in team settings, saves a backup you can import later or on another phone.',
    'Sign in with the same account at app.stackthelineup.com to plan on your computer.',
  ]],
  ['Lineup', [
    'Import your season schedule from GameChanger or an .ics file once, then pick a game from Schedule to fill in the date and opponent.',
    'Tap Edit, then drag a player to change the batting order.',
    'The switch marks a player out for the whole game and takes them out of every inning.',
    'Templates rebuild a batting order and any locked positions in one tap. Good for a standing weekday lineup.',
    'Share a Batting Order with parents, or a Coaches Guide for the dugout with the full position grid.',
    'After a game, tap the archive button on Lineup or Positions. Positions clear and the batting order stays.',
  ]],
  ['Positions', [
    'Tap a player or an open spot to assign a position.',
    'The table button at the top right shows every player and inning at once. Tap a cell to set it, for one inning or several.',
    'With pitching rules on, Pitching in the table shows who can throw, who has to rest and how many pitches they have left.',
    'The bolt fills open spots, in one inning or several. Add an instruction like "Jake pitches innings 1 to 2" and it follows that.',
    'Late arrival or early departure? Keep the player in the order and use + Absent for the innings they miss.',
    'The icon at the top right lists everything open, doubled up, or against your fair play rules.',
    'Save as template keeps this lineup for next week. Lock the spots you want repeated and leave the rest open.',
    'Finalize the lineup when it\'s set. Any change after that puts it back to Draft.',
  ]],
  ['History', [
    'Players shows innings at each position, Games holds the archive, and Team shows who has played where.',
    'Open an archived game and tap Copy to current game to use its batting order and positions again.',
    'Team also ranks bench innings from most to least.',
    'Notes save with each game: the final score, field conditions, whatever you want next week. Assistants can see them.',
  ]],
];

const TIERS = [
  ['Strength', 'Tried first'], ['Capable', 'Used if no Strength player is available'],
  ['Emergency', 'Only if nothing else is available'], ['Never', 'Never assigned'],
] as const;

export function QuickTipsForm({ onClose }: { onClose(): void }) {
  const c = usePalette();
  return (
    <Form title="Quick tips" dirty={false} onClose={onClose}>
      {TIPS.map(([tab, tips]) => (
        <Section key={tab} title={tab}>
          {tips.map((t, i) => <Line key={t} first={i === 0}><Text style={{ flex: 1, color: c.ink, fontSize: 15, lineHeight: 21 }}>{t}</Text></Line>)}
        </Section>
      ))}
      <Section title="Position preferences">
        {TIERS.map(([tier, what], i) => (
          <Line key={tier} first={i === 0}>
            <View style={{ width: 96, alignItems: 'flex-start' }}><TierPill tier={tier}>{tier}</TierPill></View>
            <Text style={{ flex: 1, color: c.ink, fontSize: 15 }}>{what}</Text>
          </Line>
        ))}
      </Section>
    </Form>
  );
}
