import {
  CheckCircle2,
  Compass,
  Fingerprint,
  Flame,
  Repeat,
  Send,
  ThermometerSnowflake,
  Users,
  WifiOff,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  CUSTOM_STATE_OPTION,
  INDIAN_STATES_AND_UTS,
  WINTER_PRESETS,
  calculatePriorityScore,
} from '../lib/scoring';
import {
  LastSubmittedRequest,
  ReliefCategory,
  ReliefRequestPayload,
  UrgencyLevel,
} from '../types/relief';

interface SosRequestFormProps {
  isEffectiveOnline: boolean;
  isSubmitting: boolean;
  isReplaying: boolean;
  lastSubmitted: LastSubmittedRequest | null;
  onSubmit: (payload: ReliefRequestPayload) => Promise<void>;
  onReplayLast: () => Promise<void>;
}

const CATEGORIES: ReliefCategory[] = ['Medical', 'Blankets', 'Ration', 'Fuel'];
const URGENCIES: UrgencyLevel[] = ['Critical', 'High', 'Medium'];

export const SosRequestForm: React.FC<SosRequestFormProps> = ({
  isEffectiveOnline,
  isSubmitting,
  isReplaying,
  lastSubmitted,
  onSubmit,
  onReplayLast,
}) => {
  const [selectedState, setSelectedState] = useState<string>('Uttarakhand');
  const [customState, setCustomState] = useState<string>('');
  const [district, setDistrict] = useState<string>('Badrinath Sector, Chamoli');
  const [category, setCategory] = useState<ReliefCategory>('Medical');
  const [urgency, setUrgency] = useState<UrgencyLevel>('Critical');
  const [strandedCount, setStrandedCount] = useState<number>(12);
  const [tempC, setTempC] = useState<number>(-7);
  const [coordinates, setCoordinates] = useState<string>('30.7433, 79.4938');
  const [notes, setNotes] = useState<string>(
    'Snowbound convoy near Hanuman Chatti; 12 pilgrims need emergency oxygen and hypothermia blankets.'
  );

  const resolvedState =
    selectedState === CUSTOM_STATE_OPTION ? customState.trim() : selectedState;

  const scorePreview = useMemo(
    () => calculatePriorityScore(category, urgency, Number(strandedCount) || 0, Number(tempC) || 0),
    [category, urgency, strandedCount, tempC]
  );

  const handleApplyPreset = (presetIndex: number) => {
    const preset = WINTER_PRESETS[presetIndex];
    if (!preset) return;
    setSelectedState(preset.state);
    setCustomState('');
    setDistrict(preset.district);
    setCategory(preset.category);
    setUrgency(preset.urgency);
    setStrandedCount(preset.strandedCount);
    setTempC(preset.tempC);
    setCoordinates(preset.coordinates);
    setNotes(preset.notes);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedState || !district.trim()) return;

    await onSubmit({
      state: resolvedState,
      district: district.trim(),
      category,
      urgency,
      strandedCount: Math.max(1, Number(strandedCount) || 1),
      tempC: Number.isFinite(Number(tempC)) ? Number(tempC) : 0,
      coordinates: coordinates.trim() || undefined,
      notes: notes.trim(),
      clientCreatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-surface-900/95 p-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Flame className="h-4 w-4 text-rose-400" />
              Volunteer SOS / Relief Intake
            </h2>
            <p className="text-xs text-slate-400">
              SHA-256 keyed via Web Crypto • Survives offline blackouts
            </p>
          </div>
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-right">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
              Live Score
            </div>
            <div className="font-mono text-base font-bold text-white">
              {scorePreview.priorityScore}
            </div>
          </div>
        </div>

        {/* Quick Winter Region Presets */}
        <div className="mt-3">
          <div className="mb-1.5 text-[11px] font-medium text-slate-400">
            Quick Winter Cut-Off Presets:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {WINTER_PRESETS.map((preset, idx) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => handleApplyPreset(idx)}
                className="rounded-md border border-slate-700/80 bg-slate-800/70 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleFormSubmit} className="mt-4 space-y-3">
          {/* State Dropdown + Custom Text */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                State / Union Territory *
              </label>
              <select
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
              >
                {INDIAN_STATES_AND_UTS.map((stateName) => (
                  <option key={stateName} value={stateName}>
                    {stateName}
                  </option>
                ))}
                <option value={CUSTOM_STATE_OPTION}>+ Custom / Other Region (Free Text)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                District / Village / Pass *
              </label>
              <input
                type="text"
                required
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="e.g. Munsiyari, Pithoragarh"
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {selectedState === CUSTOM_STATE_OPTION && (
            <div>
              <label className="mb-1 block text-xs font-medium text-cyan-300">
                Custom State / Territory Name *
              </label>
              <input
                type="text"
                required
                value={customState}
                onChange={(e) => setCustomState(e.target.value)}
                placeholder="Enter custom region or border sector"
                className="w-full rounded-lg border border-cyan-500/50 bg-surface-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-400"
              />
            </div>
          )}

          {/* Category + Urgency */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Category</label>
              <div className="grid grid-cols-2 gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                      category === cat
                        ? 'border-cyan-500 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700/80 bg-surface-950 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Urgency</label>
              <div className="grid grid-cols-3 gap-1.5">
                {URGENCIES.map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setUrgency(level)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                      urgency === level
                        ? level === 'Critical'
                          ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                          : level === 'High'
                            ? 'border-orange-500 bg-orange-500/20 text-orange-200'
                            : 'border-sky-500 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700/80 bg-surface-950 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Stranded Count, Temp C, Coordinates */}
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-300">
                <Users className="h-3 w-3 text-slate-400" />
                Stranded
              </label>
              <input
                type="number"
                min={1}
                max={100000}
                required
                value={strandedCount}
                onChange={(e) => setStrandedCount(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-300">
                <ThermometerSnowflake className="h-3 w-3 text-cyan-400" />
                Temp (°C)
              </label>
              <input
                type="number"
                min={-60}
                max={60}
                step="0.5"
                required
                value={tempC}
                onChange={(e) => setTempC(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-300">
                <Compass className="h-3 w-3 text-slate-400" />
                GPS (Opt)
              </label>
              <input
                type="text"
                value={coordinates}
                onChange={(e) => setCoordinates(e.target.value)}
                placeholder="30.06, 80.23"
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-2 font-mono text-xs text-slate-100 placeholder-slate-600 outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Field Situation Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Road blockage details, medical needs, shelter condition..."
              className="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-500"
            />
          </div>

          {/* Formula breakdown pill */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-surface-950/70 px-3 py-2 font-mono text-[11px] text-slate-400">
            <span className="text-slate-300">Formula:</span>
            <span>Med +{scorePreview.scoreBreakdown.medicalBonus}</span>
            <span>• Urg +{scorePreview.scoreBreakdown.urgencyPoints}</span>
            <span>• Stranded +{scorePreview.scoreBreakdown.strandedPoints}</span>
            <span>• Cold +{scorePreview.scoreBreakdown.coldPoints}</span>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !resolvedState || !district.trim()}
            className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-lg transition disabled:cursor-not-allowed disabled:opacity-50 ${
              isEffectiveOnline
                ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white hover:from-cyan-400 hover:to-blue-500'
                : 'border border-amber-500/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
            }`}
          >
            {isEffectiveOnline ? (
              <>
                <Send className="h-4 w-4" />
                {isSubmitting ? 'Hashing SHA-256 & Dispatching...' : 'Dispatch SOS Request'}
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4" />
                {isSubmitting ? 'Persisting to IndexedDB...' : 'Queue Offline (IndexedDB + SHA-256)'}
              </>
            )}
          </button>
        </form>
      </div>

      {/* Deterministic SHA-256 Replay Card */}
      <div className="rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-950/30 to-surface-900 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-violet-200">
              <Fingerprint className="h-4 w-4 text-violet-400" />
              SHA-256 Idempotency Replay Test
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Re-sends the exact stored payload &amp; SHA-256 key to prove DynamoDB{' '}
              <code className="text-violet-300">attribute_not_exists</code> drops duplicates.
            </p>
          </div>
          {lastSubmitted && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
        </div>

        {lastSubmitted ? (
          <div className="mt-2.5 rounded-lg border border-slate-800 bg-surface-950/80 p-2.5 font-mono text-[11px]">
            <div className="flex items-center justify-between text-slate-400">
              <span>{lastSubmitted.payload.district}</span>
              <span>{lastSubmitted.payload.category}</span>
            </div>
            <div className="mt-1 truncate text-violet-300" title={lastSubmitted.idempotencyKey}>
              key: {lastSubmitted.idempotencyKey}
            </div>
          </div>
        ) : (
          <div className="mt-2.5 rounded-lg border border-dashed border-slate-800 bg-surface-950/40 p-2.5 text-[11px] text-slate-500">
            Submit any SOS request above to arm the idempotency replay payload.
          </div>
        )}

        <button
          type="button"
          onClick={onReplayLast}
          disabled={!lastSubmitted || isReplaying || !isEffectiveOnline}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-violet-500/50 bg-violet-500/20 px-3 py-2 text-xs font-bold text-violet-100 transition hover:bg-violet-500/30 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Repeat className={`h-3.5 w-3.5 ${isReplaying ? 'animate-spin' : ''}`} />
          {!isEffectiveOnline
            ? 'Go Online to Replay Request'
            : isReplaying
              ? 'Replaying Exact SHA-256 Key...'
              : 'Replay Last Request (Expect DUPLICATE_IGNORED)'}
        </button>
      </div>
    </div>
  );
};
