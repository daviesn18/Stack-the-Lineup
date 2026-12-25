// Android: the team list, a new team, and .stlteam import. The web uses
// TeamPages.web.tsx.

import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, View } from 'react-native';

import { signal } from '@/data/analytics';
import { hasUnsaved } from '@/data/lineupSync';
import { handOffInvite, inviteFromAccount, takeInvite } from '@/data/pendingInvite';
import { copiedTeams, readList, readTeam, writeList } from '@/data/phoneCopy';
import { sendWaitingChanges } from '@/data/teamStore';
import { plainError } from '@/mobile/connection';
import { DEFAULT_INNING_COUNT } from '@/core/model';

import { signOutHere, useAuth, useIsPro } from '@/data/auth';
import { teamToAutoOpen } from '@/data/landing';
import { createTeam, importTeam, listTeams, previewImport, type ImportPreview, type TeamSummary } from '@/data/teams';
import { Body, Button, Card, Field, Loading, Notice, Page, Title, usePalette } from '@/ui/kit';
import { Text } from '@/ui/text';

export function TeamsPage() {
  const router = useRouter();
  const c = usePalette();
  const { session } = useAuth();
  const isPro = useIsPro();
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  // An invite opened before signing in, or left on the account by an email sign-up. Read once.
  const [invite] = useState(() => takeInvite() ?? inviteFromAccount(session?.user.user_metadata));
  const [offline, setOffline] = useState(false);
  const userId = session?.user.id;

  const load = useCallback(() => {
    if (invite) { handOffInvite(invite); router.replace({ pathname: '/join/[token]', params: { token: invite } }); return; }
    setLoading(true);
    // The list as last seen, straight away: with no signal, finding that out takes a while.
    const known = userId ? readList<TeamSummary[]>(userId, 'teams') : null;
    if (known) setTeams((now) => now ?? known);
    listTeams().then((list) => {
      setError(null);
      setOffline(false);
      if (userId) {
        writeList(userId, 'teams', list);
        void sendWaitingChanges(userId);
      }
      // Signing in with one team goes straight to it; with more, the coach picks.
      const only = teamToAutoOpen(list);
      if (only) router.replace({ pathname: '/team/[id]', params: { id: only.id } });
      else setTeams(list);
    }, (e: Error) => {
      // Teams already opened on this phone still open without a connection.
      if (known) setOffline(true); else setError(e.message);
    }).finally(() => setLoading(false));
  }, [router, userId, invite]);
  useFocusEffect(load);

  const open = (id: string) => router.push({ pathname: '/team/[id]', params: { id } });
  if (!teams && !error) return <Loading />;
  if (creating) {
    return (
      <NewTeam onCancel={() => setCreating(false)} onCreated={(id) => {
        signal('team.created', { teamCount: (teams?.length ?? 0) + 1 });
        setCreating(false);
        open(id);
      }} />
    );
  }
  return (
    <Page>
      <View style={styles.header}>
        <Title>Your teams</Title>
        {isPro && <Text style={[styles.pro, { color: c.accent, borderColor: c.accent }]}>PRO</Text>}
      </View>

      {error && <Notice kind="error">Couldn&apos;t load your teams. {plainError(error)}</Notice>}
      {offline && <Notice kind="warn">You&apos;re offline. Teams you&apos;ve opened on this phone still open, and lineup changes are kept until you&apos;re connected.</Notice>}
      {(error || offline) && <Button title="Try again" onPress={load} busy={loading} />}

      {teams?.length === 0 && (
        <Card>
          <Body style={{ fontWeight: '600' }}>Add your first team</Body>
          <Body muted>Start a new one here, or import a .stlteam file exported from Stack the Lineup on iPhone.</Body>
        </Card>
      )}

      {teams?.map((t) => (
        <Pressable key={t.id} accessibilityRole="link" onPress={() => open(t.id)}>
        <Card>
          <View style={styles.teamRow}>
            <View style={[styles.swatch, { backgroundColor: `#${t.colorHex}` }]} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.teamName, { color: c.ink }]}>{t.name || 'Untitled team'}</Text>
              <Text style={{ color: c.muted }}>{t.playerCount} {t.playerCount === 1 ? 'player' : 'players'}{t.sharedBy ? ` · Shared by ${t.sharedBy}` : ''}</Text>
              {t.nextGame && (
                <Text style={{ color: c.muted }}>
                  vs {t.nextGame.opponent} · {t.nextGame.gameDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                </Text>
              )}
            </View>
          </View>
        </Card>
        </Pressable>
      ))}

      <Button title="New team" onPress={() => setCreating(true)} />
      <Button title="Import a team file" kind="secondary" onPress={() => router.push('/import')} />
      <View style={styles.account}>
        <Text style={{ color: c.muted, textAlign: 'center' }}>Signed in as {session?.user.email}</Text>
        <Button title="Sign out" kind="secondary" onPress={() => signOut(session?.user.id)} />
      </View>
    </Page>
  );
}

/** Signing out erases the phone's copy, so say so first when it holds changes nobody else has. */
function signOut(userId: string | undefined) {
  const waiting = userId ? copiedTeams(userId).map((id) => readTeam(userId, id)).filter((s) => s && hasUnsaved(s)).length : 0;
  if (!waiting) { void signOutHere(); return; }
  Alert.alert('Lineup changes not sent yet', "This phone has lineup changes that haven't been saved to your account. Signing out loses them. Connect first to keep them.", [
    { text: 'Stay signed in', style: 'cancel' },
    { text: 'Sign out anyway', style: 'destructive', onPress: () => void signOutHere() },
  ]);
}

const COLORS: [hex: string, name: string][] = [
  ['1B2C5D', 'Navy'], ['0A84FF', 'Blue'], ['C62828', 'Red'], ['2E7D32', 'Green'],
  ['EF6C00', 'Orange'], ['6A1B9A', 'Purple'], ['F9A825', 'Gold'], ['212121', 'Black'],
];

function NewTeam({ onCancel, onCreated }: { onCancel(): void; onCreated(id: string): void }) {
  const c = usePalette();
  const [name, setName] = useState('');
  const [coach, setCoach] = useState('');
  const [color, setColor] = useState(COLORS[0][0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true); setError(null);
    const out = await createTeam({ name, coachName: coach, colorHex: color, gameInningCount: DEFAULT_INNING_COUNT });
    setBusy(false);
    if (out.ok) onCreated(out.teamId);
    else setError(out.reason === 'error' ? plainError(out.message) : "Couldn't create the team. Try again.");
  }

  // Android's back button leaves the form, not the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onCancel(); return true; });
    return () => sub.remove();
  }, [onCancel]);

  return (
    <Page width={560}>
      <Title>New team</Title>
      <Card>
        <Field label="Team name" value={name} onChangeText={setName} placeholder="e.g. Mudcats 10U" autoFocus />
        <Field label="Your name" value={coach} onChangeText={setCoach} placeholder="Coach name" autoComplete="name" />
        <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>TEAM COLOR</Text>
        <View style={styles.colors} accessibilityRole="radiogroup">
          {COLORS.map(([hex, label]) => (
            <Pressable key={hex} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: hex === color }}
              onPress={() => setColor(hex)} style={[styles.colorRing, { borderColor: hex === color ? c.accent : 'transparent' }]}>
              <View style={[styles.color, { backgroundColor: `#${hex}` }]} />
            </Pressable>
          ))}
        </View>
      </Card>
      {error && <Notice kind="error">{error}</Notice>}
      <Button title="Create team" onPress={() => void create()} busy={busy} disabled={!name.trim()} />
      <Button title="Cancel" kind="secondary" onPress={onCancel} disabled={busy} />
    </Page>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  account: { marginTop: 24, gap: 10 },
  colors: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  colorRing: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  color: { width: 36, height: 36, borderRadius: 18 },
  pro: { fontSize: 12, fontWeight: '700', letterSpacing: 1, borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  swatch: { width: 34, height: 34, borderRadius: 17 },
  teamName: { fontSize: 18, fontWeight: '700', letterSpacing: -0.2 },
});

type Conflict = 'alreadyYours' | 'ownedElsewhere' | null;

export function ImportPage() {
  const router = useRouter();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict>(null);
  const [busy, setBusy] = useState(false);

  async function pick() {
    setError(null); setConflict(null); setPreview(null);
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset.name.toLowerCase().endsWith('.stlteam')) {
      setError(`"${asset.name}" isn't a team file. Pick the .stlteam file you exported from the iPhone app.`);
      return;
    }
    try {
      const text = asset.file ? await asset.file.text() : await (await fetch(asset.uri)).text();
      setPreview(previewImport(text));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function run(mode: 'new' | 'replace' | 'copy') {
    if (!preview) return;
    setBusy(true); setError(null);
    const outcome = await importTeam(preview.payload, mode);
    setBusy(false);
    if (outcome.ok) router.replace({ pathname: '/team/[id]', params: { id: outcome.teamId } });
    else if (outcome.reason === 'error') setError(outcome.message);
    else setConflict(outcome.reason);
  }

  const t = preview?.team;
  return (
    <Page width={560}>
      <Title>Import a team</Title>
      <Body muted>
        Choose a .stlteam file exported from Stack the Lineup on iPhone. You get the roster, rules, schedule,
        templates, game history and saved lineups. This makes a copy in your account.
      </Body>

      <Button title={preview ? 'Choose a different file' : 'Choose .stlteam file'} kind={preview ? 'secondary' : 'primary'} onPress={pick} />
      {error && <Notice kind="error">{error}</Notice>}

      {t && preview && (
        <Card>
          <Body style={{ fontSize: 20, fontWeight: '700' }}>{t.name || 'Untitled team'}</Body>
          <Body muted>
            Exported {preview.exportedAt.toLocaleDateString()} from app version {preview.appVersion}
          </Body>
          <Body>
            {t.players.length} players · {t.gameInningCount}-inning games · {t.scheduledGames.length} scheduled games ·{' '}
            {preview.savedLineups} saved {preview.savedLineups === 1 ? 'lineup' : 'lineups'} · {t.gameLogs.length} archived
            {t.gameLogs.length === 1 ? ' game' : ' games'} · {t.lineupTemplates.length}{' '}
            {t.lineupTemplates.length === 1 ? 'template' : 'templates'}
          </Body>
          {preview.notes.map((n) => <Notice key={n} kind="warn">{n}</Notice>)}

          {conflict === 'alreadyYours' && (
            <Notice kind="warn">You already have this team here. Replacing it discards the copy in your account, including any changes made since.</Notice>
          )}
          {conflict === 'ownedElsewhere' && (
            <Notice kind="warn">
              Another coach has already imported this team (it&apos;s probably a shared team on iPhone). You can import your
              own separate copy; the two won&apos;t be linked.
            </Notice>
          )}

          <View style={{ gap: 8 }}>
            {conflict === null && <Button title="Import team" onPress={() => run('new')} busy={busy} />}
            {conflict === 'alreadyYours' && <Button title="Replace my copy" kind="danger" onPress={() => run('replace')} busy={busy} />}
            {conflict === 'ownedElsewhere' && <Button title="Import as a separate copy" onPress={() => run('copy')} busy={busy} />}
          </View>
        </Card>
      )}

      <Button title="Back to teams" kind="secondary" onPress={() => router.replace('/')} />
    </Page>
  );
}
