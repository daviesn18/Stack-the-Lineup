// Lineup templates on the web (iOS TemplatePickerView and
// TemplateLockEditorView): "Apply template" lists the team's templates and
// rebuilds the lineup from one; "Save as template" snapshots a lineup (the
// open one, or an archived game) and lets the coach lock the cells to repeat.
// The first template is free; more are Pro. The default template, which fills
// every new game, is a team setting, so only the head coach changes it.

import { useMemo, useState, type CSSProperties } from 'react';

import { activeFieldPositions } from '@/core/fairPlay';
import { shortName } from '@/core/lineupOps';
import type { Lineup, LineupTemplate } from '@/core/model';
import {
  cellKey, filledCells, holderAt, lineupHasContent, locksFromCells, lockSummary, sortTemplates, type Cell,
} from '@/core/templates';
import { canChangeSettings, canEdit, ownerDisplayName } from '@/data/sharing';
import { useTeam } from '@/data/teamStore';

import { Dialog, Group, HeaderButton, Row, TextInput, Toggle } from './controls';
import { Icon } from './Icon';
import { LockBadge, useGate } from './pro';
import { BORDER, PrimaryButton, SecondaryButton, SUB } from './Shell';
import { useWorkbench } from './state';
import { C } from './theme';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "Apply template" and "Save as template", beside Clear positions. Hidden for a coach who can only view. */
export function TemplateButtons() {
  const w = useWorkbench();
  const [open, setOpen] = useState<'apply' | 'save' | null>(null);
  const save = useSaveGate();
  if (!canEdit(w.access)) return null;
  return (
    <>
      <button type="button" className="h-link" onClick={() => setOpen('apply')}
        style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 5, color: C.blue, fontSize: 13 }}>
        <Icon name="square.stack.3d.up.fill" size={13} color={C.blue} />Apply template
      </button>
      <button type="button" className="h-link" disabled={save.state === 'pending'}
        onClick={() => (save.open ? setOpen('save') : save.ask())}
        title={save.state === 'locked' ? 'More than one template is a Pro feature' : undefined}
        style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 5, color: C.blue, fontSize: 13 }}>
        <Icon name="square.and.arrow.down" size={13} color={C.blue} />Save as template{save.state === 'locked' && <LockBadge />}
      </button>
      {open === 'apply' && <ApplyTemplateDialog onClose={() => setOpen(null)} />}
      {open === 'save' && <SaveTemplateDialog source={w.lineup} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The first template is free; another one is Pro (iOS saveAsTemplateBanner). */
export function useSaveGate() {
  const w = useWorkbench();
  return useGate('lineup_template', { templateCount: w.templates.length });
}

// MARK: - Apply

function ApplyTemplateDialog({ onClose }: { onClose(): void }) {
  const w = useWorkbench();
  const { deleteTemplate, setDefaultTemplate } = useTeam();
  const [confirm, setConfirm] = useState<{ kind: 'apply' | 'delete'; template: LineupTemplate } | null>(null);
  const list = sortTemplates(w.templates, w.defaultTemplateId);
  const owner = canChangeSettings(w.access);
  const defaultName = w.templates.find((t) => t.id === w.defaultTemplateId)?.name;

  const apply = (t: LineupTemplate) => { w.applyTemplate(t); onClose(); };
  // Warn only when there's something to lose (iOS handleTap).
  const tap = (t: LineupTemplate) => (lineupHasContent(w.lineup) ? setConfirm({ kind: 'apply', template: t }) : apply(t));

  const footnote = !list.length ? ''
    : defaultName ? `“${defaultName}” fills in automatically when you start a new game.`
      : owner ? 'Make a template your default to fill it in automatically for every new game.'
        : `${ownerDisplayName(w.access)} can choose a default template for every new game.`;

  return (
    <Dialog title="Apply template" subtitle={list.length ? plural(list.length, 'saved template') : undefined} onClose={onClose} width={600}
      footer={<>
        <span style={{ flex: 1, fontSize: 12, color: SUB, lineHeight: 1.4 }}>{footnote}</span>
        <SecondaryButton onClick={onClose}>Close</SecondaryButton>
      </>}>
      {!list.length ? (
        <div style={{ textAlign: 'center', padding: '28px 24px' }}>
          <Icon name="square.stack.3d.up.fill" size={28} color={C.label3} />
          <div style={{ fontSize: 17, fontWeight: 600, marginTop: 10 }}>Save your first rotation</div>
          <div style={{ fontSize: 14, color: SUB, lineHeight: 1.45, marginTop: 6, maxWidth: 400, marginInline: 'auto' }}>
            Build a lineup, then choose Save as template to reuse it. Lock in the assignments you want repeated, and leave the rest open for next time.
          </div>
        </div>
      ) : (
        <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden' }}>
          {list.map((t, i) => {
            const isDefault = t.id === w.defaultTemplateId;
            const summary = lockSummary(t, w.players, (p) => shortName(p));
            return (
              <div key={t.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 16px', borderTop: i ? `1px solid ${BORDER}` : 'none' }}>
                <button type="button" className="h-row" onClick={() => tap(t)} title={`Apply “${t.name}” to this game`}
                  style={{ flex: 1, minWidth: 0, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 4, borderRadius: 8, padding: '2px 4px', margin: '-2px -4px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{t.name}</span>
                    {isDefault && <Badge color={C.orange} icon="star.fill">Default</Badge>}
                    {t.positionLocks.length > 0 && <Badge color={C.blue}>{plural(t.positionLocks.length, 'lock')}</Badge>}
                  </span>
                  {summary.length > 0
                    ? <span style={{ fontSize: 12, color: SUB, lineHeight: 1.45, whiteSpace: 'pre-line' }}>{summary.join('\n')}</span>
                    : <span style={{ fontSize: 12, color: SUB }}>Batting order only. Every position stays open.</span>}
                </button>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  {owner && (
                    <IconButton icon={isDefault ? 'star.fill' : 'star'} color={isDefault ? C.orange : C.label2}
                      label={isDefault ? `Stop using “${t.name}” for new games` : `Use “${t.name}” for every new game`}
                      onClick={() => setDefaultTemplate(isDefault ? null : t.id)} />
                  )}
                  <IconButton icon="trash" color={C.red} label={`Delete “${t.name}”`} onClick={() => setConfirm({ kind: 'delete', template: t })} />
                  <HeaderButton kind="primary" onClick={() => tap(t)}>Apply</HeaderButton>
                </span>
              </div>
            );
          })}
        </div>
      )}
      {confirm?.kind === 'apply' && (
        <Confirm title="Replace current game?" action="Apply template" danger onCancel={() => setConfirm(null)}
          onConfirm={() => { setConfirm(null); apply(confirm.template); }}>
          {overwriteMessage(w.lineup, confirm.template.name)}
        </Confirm>
      )}
      {confirm?.kind === 'delete' && (
        <Confirm title={`Delete “${confirm.template.name}”?`} action="Delete" danger onCancel={() => setConfirm(null)}
          onConfirm={() => { deleteTemplate(confirm.template.id); setConfirm(null); w.showToast(`Deleted “${confirm.template.name}”`); }}>
          {confirm.template.id === w.defaultTemplateId
            ? 'It is your default template, so new games will start with an empty grid. Games already set up keep their positions.'
            : 'Games already set up from it keep their positions.'}
        </Confirm>
      )}
    </Dialog>
  );
}

/** iOS TemplatePickerView.overwriteMessage: names what applying wipes. */
function overwriteMessage(l: Lineup, name: string): string {
  const hasPositions = l.innings.some((inn) => Object.values(inn.assignments).some((p) => p !== 'Bench' && p !== 'ABS'));
  const existing = hasPositions
    ? 'Your current game already has a batting order and players assigned to positions.'
    : 'Your current game already has a batting order.';
  const replaced = hasPositions
    ? `Applying “${name}” clears every position you've assigned and replaces the batting order.`
    : `Applying “${name}” replaces it.`;
  return `${existing} ${replaced} Only the template's locked assignments are filled in. The rest of the field is unassigned.`;
}

function Badge({ color, icon, children }: { color: string; icon?: string; children: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 600, color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}>
      {icon && <Icon name={icon} size={10} color={color} />}{children}
    </span>
  );
}

function IconButton({ icon, color, label, onClick }: { icon: string; color: string; label: string; onClick(): void }) {
  return (
    <button type="button" className="h-gray" onClick={onClick} aria-label={label} title={label}
      style={{ width: 32, height: 32, borderRadius: 8, display: 'grid', placeItems: 'center' }}>
      <Icon name={icon} size={15} color={color} />
    </button>
  );
}

/** A small confirmation over a dialog (the Delete-game alert's style). */
export function Confirm({ title, action, danger, children, onCancel, onConfirm }: {
  title: string; action: string; danger?: boolean; children: string; onCancel(): void; onConfirm(): void;
}) {
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.2)', display: 'grid', placeItems: 'center' }}>
      <div role="alertdialog" aria-modal aria-label={title} className="pop"
        style={{ width: 380, background: '#fff', borderRadius: 14, padding: 20, boxShadow: '0 12px 32px rgba(0,0,0,0.2)' }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: 13, color: SUB, marginTop: 6, lineHeight: 1.45 }}>{children}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <HeaderButton onClick={onCancel}>Cancel</HeaderButton>
          <HeaderButton kind={danger ? 'danger' : 'primary'} onClick={onConfirm}>{action}</HeaderButton>
        </div>
      </div>
    </div>
  );
}

/** "Continue?" before a grid edit overrides the default template (iOS). */
export function OverrideConfirm() {
  const w = useWorkbench();
  if (!w.pendingOverride) return null;
  return (
    <Confirm title="Override your default template?" action="Continue" onCancel={() => w.resolveOverride(false)} onConfirm={() => w.resolveOverride(true)}>
      {w.pendingOverride.message}
    </Confirm>
  );
}

// MARK: - Save

/**
 * Save as template (iOS TemplateLockEditorView). `source` is the open lineup,
 * or an archived game mapped onto today's roster; from an archived game every
 * filled cell starts locked, since the coach is usually reusing the whole rotation.
 */
export function SaveTemplateDialog({ source, initialName = '', lockAll = false, onClose, onSaved }: {
  source: Lineup; initialName?: string; lockAll?: boolean; onClose(): void; onSaved?(): void;
}) {
  const w = useWorkbench();
  const { saveTemplate } = useTeam();
  const gate = useSaveGate();
  const positions = useMemo(() => activeFieldPositions(w.team.fairPlayConfig), [w.team.fairPlayConfig]);
  const every = useMemo(() => filledCells(source, positions), [source, positions]);
  const [name, setName] = useState(initialName);
  const [locked, setLocked] = useState<Set<string>>(() => new Set(lockAll ? every.map(cellKey) : []));
  const [makeDefault, setMakeDefault] = useState(false);
  const owner = canChangeSettings(w.access);
  const innings = source.innings.length;
  const currentDefault = w.templates.find((t) => t.id === w.defaultTemplateId);
  const asDefault = makeDefault && locked.size > 0;

  const isFull = (cells: Cell[]) => cells.length > 0 && cells.every((c) => locked.has(cellKey(c)));
  const toggle = (cells: Cell[]) => {
    if (!cells.length) return;
    const next = new Set(locked);
    if (isFull(cells)) cells.forEach((c) => next.delete(cellKey(c)));
    else cells.forEach((c) => next.add(cellKey(c)));
    setLocked(next);
  };

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    // Only paywall once Pro is known to be off; never drop a template someone may have paid for (iOS).
    if (!gate.open) { if (gate.state === 'locked') gate.ask(); return; }
    const cells = every.filter((c) => locked.has(cellKey(c)));
    saveTemplate({
      id: crypto.randomUUID().toUpperCase(), name: trimmed, battingOrder: [...source.battingOrder], createdAt: new Date(),
      positionLocks: locksFromCells(source, cells, () => crypto.randomUUID().toUpperCase()),
    }, asDefault);
    onClose();
    w.showToast(`Saved “${trimmed}”`);
    onSaved?.();
  };

  const defaultHelp = !locked.size ? 'Lock at least one cell below to use this template for every new game.'
    : !makeDefault ? 'Fills in these locked assignments whenever you start a new game. You can still change any of them game by game.'
      : currentDefault && currentDefault.name !== name.trim()
        ? `These locked assignments will fill in automatically when you start a new game, replacing “${currentDefault.name}” as your default template.`
        : 'These locked assignments will fill in automatically when you start a new game. Your batting order carries over from the previous game as usual.';

  return (
    <Dialog title="Save as template" subtitle={lockAll ? 'From an archived game' : 'From this game'} onClose={onClose} width={Math.min(980, 300 + innings * 76)}
      footer={<>
        <span style={{ flex: 1, fontSize: 12, color: SUB, lineHeight: 1.4 }}>
          {plural(locked.size, 'locked cell')}. The batting order is saved as it is now.
        </span>
        <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
        <PrimaryButton height={32} icon="square.and.arrow.down" onClick={save} disabled={!name.trim() || gate.state === 'pending'}
          title={!name.trim() ? 'Name the template' : undefined}>
          Save template{gate.state === 'locked' && <LockBadge />}
        </PrimaryButton>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <Group label="Template">
          <Row label="Name"><TextInput value={name} onChange={setName} placeholder="Saturday rotation" label="Template name" width={260} autoFocus /></Row>
          {owner ? (
            <Row label="Use for every new game" help={defaultHelp}>
              <Toggle on={asDefault} label="Use for every new game" onChange={() => locked.size && setMakeDefault(!makeDefault)} />
            </Row>
          ) : (
            <Row label="Use for every new game" help={`Only ${ownerDisplayName(w.access)} can choose the team's default template.`}>
              <span />
            </Row>
          )}
        </Group>
        <section>
          <div style={{ fontSize: 13, fontWeight: 600, padding: '0 4px', marginBottom: 4 }}>Position locks</div>
          <div style={{ fontSize: 13, color: SUB, padding: '0 4px', marginBottom: 10, lineHeight: 1.4 }}>
            {lockAll
              ? 'Every filled cell starts locked. Click a cell to leave that spot open, or click All, a position or an inning to change a whole group.'
              : 'Click a filled cell to lock it into the template, or click All, a position or an inning to lock a whole group. Everything else stays open for you or Auto-Fill next time.'}
          </div>
          <div style={{ background: '#fff', borderRadius: 12, padding: 12, overflowX: 'auto' }}>
            <div role="grid" aria-label="Position locks" style={{ display: 'grid', gridTemplateColumns: `64px repeat(${innings}, minmax(68px, 1fr))`, gap: 4 }}>
              <HeaderCell active={every.length > 0} onClick={() => toggle(every)} label={isFull(every) ? 'Unlock all cells' : 'Lock all cells'}>
                {isFull(every) ? 'None' : 'All'}
              </HeaderCell>
              {Array.from({ length: innings }, (_, i) => {
                const col = every.filter((c) => c.inning === i);
                return <HeaderCell key={i} center active={col.length > 0} onClick={() => toggle(col)} label={`${isFull(col) ? 'Unlock' : 'Lock'} inning ${i + 1}`}>{`Inn ${i + 1}`}</HeaderCell>;
              })}
              {positions.map((pos) => {
                const row = every.filter((c) => c.position === pos);
                return [
                  <HeaderCell key={pos} active={row.length > 0} onClick={() => toggle(row)} label={`${isFull(row) ? 'Unlock' : 'Lock'} all ${pos}`}>{pos}</HeaderCell>,
                  ...Array.from({ length: innings }, (_, i) => {
                    const pid = holderAt(source, i, pos);
                    const p = pid ? w.byId.get(pid) : undefined;
                    const key = cellKey({ position: pos, inning: i });
                    return <LockCell key={key} name={p ? w.nameOf(p) : undefined} on={locked.has(key)}
                      label={`${pos}, inning ${i + 1}`} onClick={() => toggle([{ position: pos, inning: i }])} />;
                  }),
                ];
              })}
            </div>
          </div>
        </section>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function HeaderCell({ children, active, center, label, onClick }: { children: string; active: boolean; center?: boolean; label: string; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} disabled={!active} aria-label={label} title={active ? label : undefined}
      style={{ justifySelf: center ? 'center' : 'start', alignSelf: 'center', padding: '3px 9px', borderRadius: 999, fontSize: 12, fontWeight: 600,
        color: active ? C.blue : SUB, background: active ? 'rgba(0,122,255,0.10)' : 'transparent', cursor: active ? 'pointer' : 'default' }}>
      {children}
    </button>
  );
}

function LockCell({ name, on, label, onClick }: { name?: string; on: boolean; label: string; onClick(): void }) {
  const look: CSSProperties = on ? { background: C.blue, color: '#fff' }
    : name ? { background: C.gray6, color: C.label, outline: `1px dashed ${C.gray3}`, outlineOffset: -1 }
      : { background: C.gray6, color: C.label3 };
  return (
    <button type="button" role="gridcell" onClick={onClick} disabled={!name} aria-pressed={on}
      aria-label={name ? `${label}: ${name}, ${on ? 'locked' : 'open'}` : `${label}: empty`}
      style={{ height: 42, borderRadius: 7, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, fontSize: 12, fontWeight: 600, cursor: name ? 'pointer' : 'default', ...look }}>
      <span className="ellipsis" style={{ maxWidth: '100%', padding: '0 4px' }}>{name ?? '–'}</span>
      {name && <Icon name={on ? 'lock.fill' : 'lock.open'} size={10} color={on ? '#fff' : C.label2} />}
    </button>
  );
}
