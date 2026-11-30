import React, { useState, useRef, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import clsx from 'clsx';
import {
  Plus,
  X,
  Search,
  ChevronRight,
  CheckCircle2,
  Clock,
  Users,
  Sparkles,
  Trash2,
  ArrowLeft,
  FolderKanban,
  AlertCircle,
  Layers,
  Check,
  Globe,
  Smartphone,
  Megaphone,
  Zap,
  Palette,
  Wrench,
  GraduationCap,
  Briefcase,
  GripVertical,
  ShieldCheck,
  Cloud,
  Headphones,
  Pencil,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ShoppingCart,
  Image as ImageIcon,
  Building2,
  Wallet,
  Lock,
  Crown,
  HeartHandshake,
} from 'lucide-react';
import { useProjectStore, projectTemplates, ProjectTask, ProjectTemplate, Project, getProjectTaskStats, getProjectTimeProgress, getProjectPace, getAssigneeIds, isTaskAssignedTo, getSupportOwnerIds } from '@stores/projectStore';
import { useUserStore } from '@stores/userStore';
import { useTaskStore } from '@stores/taskStore';
import { useNotificationStore } from '@stores/notificationStore';
import { useChatStore } from '@stores/chatStore';
import { useToastStore } from '@components/Toast';
import { useUIStore } from '@stores/uiStore';
import { MemberTooltip, MemberInfo } from '@components/MemberTooltip';
import { ReferencesSection } from '@components/shared/ReferencesSection';
import type { Attachment, TaskLink } from '@/types/index';
import { projectDb, projectValueHistoryDb, mediaLibraryDb, type MediaLibraryItem } from '@/lib/dataService';
import { useSettingsStore } from '@stores/settingsStore';

const getTemplateIcon = (templateId: string, size: number = 24) => {
  const icons: Record<string, React.ReactNode> = {
    'web-app': <Globe size={size} strokeWidth={1.5} />,
    'mobile-app': <Smartphone size={size} strokeWidth={1.5} />,
    'marketing': <Megaphone size={size} strokeWidth={1.5} />,
    'product-sales': <ShoppingCart size={size} strokeWidth={1.5} />,
    'api-service': <Zap size={size} strokeWidth={1.5} />,
    'design-system': <Palette size={size} strokeWidth={1.5} />,
    'training': <GraduationCap size={size} strokeWidth={1.5} />,
    'services': <Briefcase size={size} strokeWidth={1.5} />,
    'cybersecurity': <ShieldCheck size={size} strokeWidth={1.5} />,
    'cloud-computing': <Cloud size={size} strokeWidth={1.5} />,
    'support': <Headphones size={size} strokeWidth={1.5} />,
    'custom': <Wrench size={size} strokeWidth={1.5} />,
  };
  return icons[templateId] || <FolderKanban size={size} strokeWidth={1.5} />;
};

/** Renders a project's uploaded company logo (data URL stored in project.icon)
 *  as a circular badge, or null when no logo was uploaded. Shown alongside
 *  (not instead of) the template's outline icon. */
const renderProjectLogo = (project: { icon: string }, sizeClass: string = 'w-10 h-10') => {
  if (!project.icon || !project.icon.startsWith('data:image')) return null;
  return (
    <img
      src={project.icon}
      alt="Company logo"
      className={clsx(sizeClass, 'rounded-full object-cover border-2 border-white dark:border-slate-800 shadow-sm flex-shrink-0')}
    />
  );
};

// ── Central Media Library ─────────────────────────────────────────────
// Everything ever uploaded (project logos, company logos) lands here so
// it can be re-picked instead of re-uploaded. Stored in:
/// - mock mode: localStorage 'purplebee-media-library' (no DB)
//  - live mode: Supabase media_library table (RLS team-scoped)
const MEDIA_LIBRARY_KEY = 'purplebee-media-library';

function loadMockMedia(): MediaLibraryItem[] {
  try {
    const raw = localStorage.getItem(MEDIA_LIBRARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MediaLibraryItem[];
    return parsed.map((m) => ({ ...m, createdAt: new Date(m.createdAt) }));
  } catch { return []; }
}

function saveMockMedia(items: MediaLibraryItem[]) {
  try { localStorage.setItem(MEDIA_LIBRARY_KEY, JSON.stringify(items.slice(0, 200))); } catch { /* quota */}
}

const useMediaLibrary = () => {
  const [items, setItems] = useState<MediaLibraryItem[]>(() => loadMockMedia());
  const keepMockData = useSettingsStore((s) => s.keepMockData);
  const teamId = useUserStore((s) => s.currentTeamId);
  const userId = useUserStore((s) => s.user?.id);
  const userName = useUserStore((s) => s.user?.name || '');
  const refresh = React.useCallback(async () => {
    if (keepMockData) { setItems(loadMockMedia()); return; }
    const rows = await mediaLibraryDb.fetchAll(teamId, keepMockData);
    if (rows) setItems(rows);
    else setItems(loadMockMedia());
  }, [keepMockData, teamId]);

  React.useEffect(() => { refresh(); }, [refresh]);

  const add = React.useCallback(async (dataUrl: string, meta: { name?: string; size?: number | null; type?: string | null }) => {
    const item: MediaLibraryItem = {
      id: uuidv4(),
      url: dataUrl,
      name: meta.name || 'Image',
      size: meta.size ?? null,
      type: meta.type ?? null,
      teamId: teamId ?? null,
      uploadedBy: userId || '',
      createdAt: new Date(),
    };
    if (keepMockData || !userId) {
      const next = [item, ...loadMockMedia()];
      saveMockMedia(next);
      setItems(next);
      return item.url;
    }
    const dbId = await mediaLibraryDb.insert(
      { url: item.url, name: item.name, size: item.size, type: item.type, teamId: item.teamId, uploadedBy: userId },
      keepMockData,
    );
    if (dbId) {
      const saved = { ...item, id: dbId };
      setItems((prev) => [saved, ...prev]);
      return item.url;
    }
    // Fallback: keep locally so a failed DB insert doesn't "lose" the image
    const next = [item, ...loadMockMedia()];
    saveMockMedia(next);
    setItems(next);
    return item.url;
  }, [keepMockData, teamId, userId, userName]);

  return { items, add, refresh };
};

// ── Image Picker Modal (pick a previously uploaded image) ─────────────
const ImagePickerModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onPick: (dataUrl: string) => void;
}> = ({ isOpen, onClose, onPick }) => {
  const { items } = useMediaLibrary();
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className={clsx(
          'relative w-full max-w-lg rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto',
          'bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-slate-700">
          <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">Choose an image</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">
            <X size={16} />
          </button>
        </div>
        <div className="p-5">
          {items.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-slate-500 text-center py-8">
              No images in the library yet. Upload one and it'll be saved here for next time.
            </p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {items.map((m) => (
                <button
                  key={m.id}
                  onClick={() => { onPick(m.url); onClose(); }}
                  className="group relative rounded-xl overflow-hidden border-2 border-transparent hover:border-purple-500 transition-all aspect-square bg-gray-50 dark:bg-slate-700/30"
                  title={`${m.name}${m.size ? ` (${Math.round(m.size / 1024)}KB)` : ''}`}
                >
                  <img src={m.url} alt={m.name} className="w-full h-full object-cover" />
                  <span className="absolute inset-0 bg-purple-600/0 group-hover:bg-purple-600/20 transition-colors" />
                  <span className="absolute bottom-1 left-1 right-1 text-[10px] text-white bg-black/50 rounded px-1 py-0.5 truncate text-center">
                    {m.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ── Status config ──────────────────────────────────────────────────────
const statusConfig: Record<string, { label: string; color: string; bg: string }> = {
  planning: { label: 'Planning', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-100 dark:bg-blue-900/30' },
  active: { label: 'Active', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-100 dark:bg-emerald-900/30' },
  'on-hold': { label: 'On Hold', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-100 dark:bg-amber-900/30' },
  completed: { label: 'Completed', color: 'text-gray-600 dark:text-gray-400', bg: 'bg-gray-100 dark:bg-gray-700/30' },
  support: { label: 'Support / Maintenance', color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-100 dark:bg-teal-900/30' },
};

const priorityConfig: Record<string, { label: string; color: string; dot: string }> = {
  urgent: { label: 'Urgent', color: 'text-red-600 dark:text-red-400', dot: 'bg-red-500' },
  high: { label: 'High', color: 'text-orange-600 dark:text-orange-400', dot: 'bg-orange-500' },
  medium: { label: 'Medium', color: 'text-blue-600 dark:text-blue-400', dot: 'bg-blue-500' },
  low: { label: 'Low', color: 'text-gray-500 dark:text-gray-400', dot: 'bg-gray-400' },
};

// ── Project Value + Card Display (shared by Create & Edit modals) ────────
const CURRENCIES = ['ZAR', 'USD', 'EUR', 'GBP'];

const CARD_DISPLAY_FIELDS: { key: keyof NonNullable<Project['cardDisplay']>; label: string }[] = [
  { key: 'status', label: 'Status' },
  { key: 'progress', label: 'Progress' },
  { key: 'value', label: 'Project Value' },
  { key: 'projectManager', label: 'Project Manager' },
  { key: 'team', label: 'Team' },
  { key: 'taskCompletion', label: 'Task Completion' },
  { key: 'projectType', label: 'Project Type' },
  { key: 'plannedCompletion', label: 'Planned Completion' },
];

const DEFAULT_CARD_DISPLAY: NonNullable<Project['cardDisplay']> = {
  status: true, progress: true, value: false, team: true, projectManager: false, taskCompletion: true,
  projectType: false, plannedCompletion: false,
};

const PROJECT_TYPES: { value: NonNullable<Project['projectType']>; label: string }[] = [
  { value: 'internal', label: 'Internal' },
  { value: 'external', label: 'External' },
];

/** Formats a Date as YYYY-MM-DD for a native <input type="date"> value. */
const toDateInputValue = (d?: Date | null) => {
  if (!d) return '';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
};

/** Days remaining until a support/hosting end date — counts down each day. */
const daysLeftLabel = (d?: Date) => {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  const days = Math.ceil((dt.getTime() - Date.now()) / 86400000);
  return days > 0 ? `${days} days left` : days === 0 ? 'Due today' : 'Expired';
};

interface ProjectValueSectionProps {
  amount: string;
  onAmountChange: (v: string) => void;
  currency: string;
  onCurrencyChange: (v: string) => void;
  visibility: NonNullable<Project['valueVisibility']>;
  onVisibilityChange: (v: NonNullable<Project['valueVisibility']>) => void;
  visibleUserIds: string[];
  onVisibleUserIdsChange: (ids: string[]) => void;
  cardDisplay: NonNullable<Project['cardDisplay']>;
  onCardDisplayChange: (cd: NonNullable<Project['cardDisplay']>) => void;
  assignableMembers: { id: string; name: string }[];
  expanded: boolean;
  onToggleExpanded: () => void;
  plannedStart: string;
  onPlannedStartChange: (v: string) => void;
  plannedCompletion: string;
  onPlannedCompletionChange: (v: string) => void;
  /** Project Lead — '' means "not assigned" (card falls back to the creator). */
  projectLeadId: string;
  onProjectLeadChange: (id: string) => void;
}

/** Optional per-project financial value, planned timeline + who can see the
 *  value + which fields show on this project's card. Purely additive —
 *  collapsed by default, never required. */
const ProjectValueSection: React.FC<ProjectValueSectionProps> = ({
  amount, onAmountChange, currency, onCurrencyChange,
  visibility, onVisibilityChange, visibleUserIds, onVisibleUserIdsChange,
  cardDisplay, onCardDisplayChange, assignableMembers, expanded, onToggleExpanded,
  plannedStart, onPlannedStartChange, plannedCompletion, onPlannedCompletionChange,
  projectLeadId, onProjectLeadChange,
}) => {
  const toggleMember = (id: string) => {
    onVisibleUserIdsChange(
      visibleUserIds.includes(id) ? visibleUserIds.filter((u) => u !== id) : [...visibleUserIds, id]
    );
  };
  const toggleCardField = (key: keyof NonNullable<Project['cardDisplay']>) => {
    onCardDisplayChange({ ...cardDisplay, [key]: !cardDisplay[key] });
  };

  return (
    <div>
      <button
        type="button"
        onClick={onToggleExpanded}
        className="flex items-center justify-between w-full text-left group"
      >
        <span className="text-sm font-medium text-gray-700 dark:text-slate-300 inline-flex items-center gap-1.5">
          <Wallet size={14} className="text-gray-400 dark:text-slate-500" />
          Project Planning, Value &amp; Card Display <span className="text-gray-400 dark:text-slate-500 font-normal">(optional)</span>
          {amount.trim() !== '' && (
            <span className="ml-1 text-xs text-purple-600 dark:text-purple-400 font-normal">value set</span>
          )}
        </span>
        <ChevronDown
          size={16}
          className={clsx(
            'text-gray-400 dark:text-slate-500 group-hover:text-purple-500 transition-transform',
            expanded && 'rotate-180'
          )}
        />
      </button>
      {expanded && (
        <div className="mt-2 p-3 rounded-xl bg-gray-50/50 dark:bg-slate-800/20 border border-gray-200 dark:border-slate-700/50 space-y-4">
          {/* Project Lead — the single member accountable for this project.
              Shown on the project card / detail header; '' = not assigned
              (the card then falls back to showing the creator). */}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1 inline-flex items-center gap-1.5">
              <Crown size={11} className="text-amber-500" /> Project Lead
            </label>
            <select
              value={projectLeadId}
              onChange={(e) => onProjectLeadChange(e.target.value)}
              className={clsx(
                'w-full rounded-lg px-3 py-2 text-sm',
                'bg-white border border-gray-300 text-gray-800',
                'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100',
                'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 cursor-pointer'
              )}
            >
              <option value="">No lead assigned yet</option>
              {assignableMembers.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-1">
              The one person who owns this project end-to-end — everyone else can still be assigned tasks.
            </p>
          </div>

          {/* Amount + currency */}
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">Amount</label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => onAmountChange(e.target.value)}
                placeholder="0.00"
                className={clsx(
                  'w-full rounded-lg px-3 py-2 text-sm',
                  'bg-white border border-gray-300 text-gray-800 placeholder-gray-400',
                  'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                  'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                )}
              />
            </div>
            <div className="w-28">
              <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">Currency</label>
              <select
                value={currency}
                onChange={(e) => onCurrencyChange(e.target.value)}
                className={clsx(
                  'w-full rounded-lg px-2 py-2 text-sm',
                  'bg-white border border-gray-300 text-gray-800',
                  'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100',
                  'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 cursor-pointer'
                )}
              >
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          {/* Planned timeline — used only to compute time-progress, never stored as a percentage */}
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">Planned Start</label>
              <input
                type="date"
                value={plannedStart}
                onChange={(e) => onPlannedStartChange(e.target.value)}
                className={clsx(
                  'w-full rounded-lg px-3 py-2 text-sm',
                  'bg-white border border-gray-300 text-gray-800',
                  'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100',
                  'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                )}
              />
            </div>
            <div className="flex-1">
              <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">Planned Completion</label>
              <input
                type="date"
                value={plannedCompletion}
                onChange={(e) => onPlannedCompletionChange(e.target.value)}
                className={clsx(
                  'w-full rounded-lg px-3 py-2 text-sm',
                  'bg-white border border-gray-300 text-gray-800',
                  'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100',
                  'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                )}
              />
            </div>
          </div>

          {/* Visibility */}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1 inline-flex items-center gap-1">
              <Lock size={11} /> Who can see this?
            </label>
            <select
              value={visibility}
              onChange={(e) => onVisibilityChange(e.target.value as NonNullable<Project['valueVisibility']>)}
              className={clsx(
                'w-full rounded-lg px-3 py-2 text-sm',
                'bg-white border border-gray-300 text-gray-800',
                'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100',
                'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 cursor-pointer'
              )}
            >
              <option value="admins">Admins only (safest, default)</option>
              <option value="managers">Managers and above</option>
              <option value="team">Everyone on the project</option>
              <option value="selected">Selected users</option>
            </select>
            <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-1">
              Enforced server-side — even if the card is set to show Project Value, only people permitted here will ever see the amount.
            </p>
            {visibility === 'selected' && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {assignableMembers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMember(m.id)}
                    className={clsx(
                      'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                      visibleUserIds.includes(m.id)
                        ? 'bg-purple-100 border-purple-300 text-purple-700 dark:bg-purple-900/30 dark:border-purple-700 dark:text-purple-300'
                        : 'bg-white border-gray-200 text-gray-500 dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-400'
                    )}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Card display toggles */}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1.5">Card Display</label>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {CARD_DISPLAY_FIELDS.map((f) => (
                <label key={f.key} className="flex items-center gap-2 text-sm text-gray-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={!!cardDisplay[f.key]}
                    onChange={() => toggleCardField(f.key)}
                    className="rounded border-gray-300 dark:border-slate-600 text-purple-600 focus:ring-purple-500/30"
                  />
                  {f.label}
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ── Create Project Modal ───────────────────────────────────────────────
const CreateProjectModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { createProject } = useProjectStore();
  const { addNotification } = useNotificationStore();
  const user = useUserStore((s) => s.user);
  const assignableMembers = useUserStore((s) => s.assignableMembers);
  const { items: mediaItems, add: addToMediaLibrary } = useMediaLibrary();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // Multi-select: users can pick several templates; each selected template's
  // suggested tasks are then reviewed under its own tab in step 2.
  const [selectedTemplates, setSelectedTemplates] = useState<string[]>([]);
  // Keys are `${templateId}:${taskIndex}` so tasks from different templates
  // never collide; custom tasks use `custom:${index}` in `assignments`.
  const [selectedTasks, setSelectedTasks] = useState<Set<string>>(new Set());
  const [activeTemplateTab, setActiveTemplateTab] = useState<string | null>(null);
  const [customTaskInput, setCustomTaskInput] = useState('');
  const [customTaskDescription, setCustomTaskDescription] = useState('');
  const [customTasks, setCustomTasks] = useState<{ title: string; description: string; priority: 'low' | 'medium' | 'high' | 'urgent'; estimatedHours: number; tags: string[] }[]>([]);
  // Single owner (spec §1): each task key maps to at most ONE owner id.
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [productName, setProductName] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState('');
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [refAttachments, setRefAttachments] = useState<Attachment[]>([]);
  const [refLinks, setRefLinks] = useState<TaskLink[]>([]);
  const [showReferences, setShowReferences] = useState(false);
  const [valueAmount, setValueAmount] = useState('');
  const [valueCurrency, setValueCurrency] = useState('ZAR');
  const [valueVisibility, setValueVisibility] = useState<NonNullable<Project['valueVisibility']>>('admins');
  const [valueVisibleUserIds, setValueVisibleUserIds] = useState<string[]>([]);
  const [cardDisplay, setCardDisplay] = useState<NonNullable<Project['cardDisplay']>>(DEFAULT_CARD_DISPLAY);
  const [showValueSection, setShowValueSection] = useState(false);
  const [projectType, setProjectType] = useState<NonNullable<Project['projectType']>>('external');
  const [projectLeadId, setProjectLeadId] = useState('');
  const [plannedStart, setPlannedStart] = useState('');
  const [plannedCompletion, setPlannedCompletion] = useState('');

  const selectedTemplateObjects = selectedTemplates
    .map((id) => projectTemplates.find((t) => t.id === id))
    .filter((t): t is ProjectTemplate => t !== undefined);
  // Primary template — drives the created project's icon/colour/templateId.
  // 'custom' only wins when it's the ONLY selection.
  const template =
    selectedTemplateObjects.find((t) => t.id !== 'custom') ?? selectedTemplateObjects[0];
  const isProductSales = selectedTemplates.includes('product-sales');
  // Templates whose suggested-tasks list gets its own tab in step 2
  // ('custom' contributes none — it has no suggested tasks by design).
  const templatesWithTasks = selectedTemplateObjects.filter((t) => t.id !== 'custom' && t.tasks.length > 0);
  // Derived, never stored: if the clicked tab's template gets deselected we
  // silently fall back to the first still-selected one.
  const tabTemplate =
    templatesWithTasks.find((t) => t.id === activeTemplateTab) ?? templatesWithTasks[0] ?? null;

  const reset = () => {
    setStep(1);
    setName('');
    setDescription('');
    setSelectedTemplates([]);
    setSelectedTasks(new Set());
    setActiveTemplateTab(null);
    setCustomTaskInput('');
    setCustomTaskDescription('');
    setCustomTasks([]);
    setAssignments({});
    setProductName('');
    setLogoDataUrl(null);
    setLogoError('');
    setRefAttachments([]);
    setRefLinks([]);
    setShowReferences(false);
    setValueAmount('');
    setValueCurrency('ZAR');
    setValueVisibility('admins');
    setValueVisibleUserIds([]);
    setCardDisplay(DEFAULT_CARD_DISPLAY);
    setShowValueSection(false);
    setProjectType('external');
    setProjectLeadId('');
    setPlannedStart('');
    setPlannedCompletion('');
  };

  const MAX_LOGO_BYTES = 1024 * 1024; // 1MB — keeps the DB row small since it's stored as a data URL
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError('');
    if (!file.type.startsWith('image/')) {
      setLogoError('Please choose an image file.');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo must be under 1MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setLogoDataUrl(result);
      // Save to the central media library so it can be re-picked later
      addToMediaLibrary(result, { name: file.name, size: file.size, type: file.type });
    };
    reader.readAsDataURL(file);
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  /** Toggle a template in/out of the selection — several can be active at once. */
  const handleSelectTemplate = (templateId: string) => {
    const removing = selectedTemplates.includes(templateId);
    const next = removing
      ? selectedTemplates.filter((id) => id !== templateId)
      : [...selectedTemplates, templateId];
    setSelectedTemplates(next);

    const prefix = `${templateId}:`;
    if (removing) {
      // Drop everything that belonged to the deselected template.
      setSelectedTasks((prev) => new Set([...prev].filter((k) => !k.startsWith(prefix))));
      setAssignments((prev) => {
        const kept: Record<string, string> = {};
        for (const [k, v] of Object.entries(prev)) if (!k.startsWith(prefix)) kept[k] = v;
        return kept;
      });
    } else {
      const tmpl = projectTemplates.find((t) => t.id === templateId);
      if (tmpl && tmpl.tasks.length > 0) {
        // Pre-select all of the newly added template's suggested tasks
        setSelectedTasks((prev) => {
          const s = new Set(prev);
          tmpl.tasks.forEach((_, i) => s.add(`${tmpl.id}:${i}`));
          return s;
        });
      }
    }
  };

  const toggleTask = (templateId: string, index: number) => {
    const key = `${templateId}:${index}`;
    setSelectedTasks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const addCustomTask = () => {
    if (!customTaskInput.trim()) return;
    setCustomTasks([
      ...customTasks,
      { title: customTaskInput.trim(), description: customTaskDescription.trim(), priority: 'medium', estimatedHours: 4, tags: [] },
    ]);
    setCustomTaskInput('');
    setCustomTaskDescription('');
  };

  const removeCustomTask = (i: number) => {
    setCustomTasks(customTasks.filter((_, idx) => idx !== i));
  };

  const handleCreate = () => {
    if (!name.trim() || !user) {
      reset();
      onClose();
      return;
    }

    try {
      const taskList: Omit<ProjectTask, 'id'>[] = [];

      // Add selected template tasks — every selected template contributes its
      // own ticked tasks (keys are `${templateId}:${index}`).
      selectedTemplateObjects.forEach((tmpl) => {
        if (tmpl.id === 'custom') return;
        tmpl.tasks.forEach((t, i) => {
          const key = `${tmpl.id}:${i}`;
          if (selectedTasks.has(key)) {
            const single = assignments[key];
            taskList.push({
              title: t.title,
              description: t.description,
              priority: t.priority,
              estimatedHours: t.estimatedHours,
              tags: t.tags,
              assignedTo: single || undefined,
              assignedToIds: single ? [single] : undefined,
              order: taskList.length + 1,
              templateId: tmpl.id,
            });
          }
        });
      });

      // Add custom tasks — no templateId (they fall into the "All"/un-grouped view)
      customTasks.forEach((t, i) => {
        const single = assignments[`custom:${i}`];
        taskList.push({
          title: t.title,
          description: t.description,
          priority: t.priority,
          estimatedHours: t.estimatedHours,
          tags: t.tags,
          assignedTo: single || undefined,
          assignedToIds: single ? [single] : undefined,
          order: taskList.length + 1,
          templateId: null,
        });
      });

      const projectName = name.trim();

      const allTemplateIds = [...new Set(selectedTemplates)];
      const projectId = createProject({
        name: projectName,
        description: description.trim(),
        templateId: template?.id || 'custom',
        templateIds: allTemplateIds.length > 0 ? allTemplateIds : undefined,
        icon: logoDataUrl || template?.icon || '🔧',
        color: template?.color || '#6b7280',
        tasks: taskList,
        createdBy: user.id,
        productName: isProductSales ? productName.trim() || undefined : undefined,
        attachments: refAttachments.length > 0 ? refAttachments : undefined,
        links: refLinks.length > 0 ? refLinks : undefined,
        value: valueAmount.trim() !== '' ? Number(valueAmount) : undefined,
        currency: valueAmount.trim() !== '' ? valueCurrency : undefined,
        valueVisibility,
        valueVisibleUserIds: valueVisibility === 'selected' && valueVisibleUserIds.length > 0 ? valueVisibleUserIds : undefined,
        cardDisplay,
        projectType,
        projectLeadId: projectLeadId || undefined,
        plannedStartDate: plannedStart ? new Date(plannedStart) : undefined,
        plannedCompletionDate: plannedCompletion ? new Date(plannedCompletion) : undefined,
      });

      // Members with a task assigned to them get the richer "assigned you N
      // tasks" notification; every other team member still gets a plainer
      // "new project" announcement so nobody misses that it was created.
      const assignedMembers = new Map<string, number>(); // userId → task count
      taskList.forEach((t) => {
        for (const id of getAssigneeIds(t)) {
          if (id && id !== user.id) {
            assignedMembers.set(id, (assignedMembers.get(id) || 0) + 1);
          }
        }
      });

      assignedMembers.forEach((taskCount, memberId) => {
        addNotification({
          userId: memberId,
          type: 'project-invite',
          title: 'Added to project',
          message: `${user.name} created "${projectName}" and assigned you ${taskCount} task${taskCount > 1 ? 's' : ''}`,
          read: false,
          actionUrl: `#projects?projectId=${projectId}`,
        });
      });

      assignableMembers
        .filter((m) => m.id !== user.id && !assignedMembers.has(m.id))
        .forEach((member) => {
          addNotification({
            userId: member.id,
            type: 'project-updated',
            title: 'New project',
            message: `${user.name} created a new project — "${projectName}"`,
            read: false,
            actionUrl: `#projects?projectId=${projectId}`,
          });
        });
    } catch (err) {
      console.error('[Projects] handleCreate error:', err);
    } finally {
      reset();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="fixed inset-0 bg-black/50" />
      <div
        className={clsx(
          'relative w-full max-w-3xl mx-0 sm:mx-4 max-h-[100dvh] sm:max-h-[90vh] overflow-y-auto',
          'bg-white dark:bg-gradient-to-b dark:from-slate-800 dark:to-slate-900',
          'border-0 sm:border border-gray-200 dark:border-slate-700/50 rounded-none sm:rounded-2xl shadow-2xl',
          'h-[100dvh] sm:h-auto'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between p-4 sm:p-6 border-b border-gray-200 dark:border-slate-700/50 bg-white dark:bg-slate-800 rounded-none sm:rounded-t-2xl">
          <div className="flex items-center gap-3">
            {step > 1 && (
              <button onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)} className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">
                <ArrowLeft size={18} className="text-gray-500 dark:text-slate-400" />
              </button>
            )}
            <div>
              <h2 className="text-xl font-bold text-gray-900 dark:text-slate-100">Create Project</h2>
              <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">
                {step === 1 && 'Choose a project template'}
                {step === 2 && 'Select and customize tasks'}
                {step === 3 && 'Assign tasks to team members'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {/* Step indicator */}
            <div className="flex items-center gap-1.5">
              {[1, 2, 3].map((s) => (
                <div
                  key={s}
                  className={clsx(
                    'w-2 h-2 rounded-full transition-all',
                    step >= s ? 'bg-purple-600 dark:bg-purple-400' : 'bg-gray-300 dark:bg-slate-600'
                  )}
                />
              ))}
            </div>
            <button onClick={() => { reset(); onClose(); }} className="text-gray-400 hover:text-gray-600 dark:text-slate-400 dark:hover:text-slate-300 transition-colors">
              <X size={24} />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {/* Step 1: Template selection + name */}
          {step === 1 && (
            <div className="space-y-6">
              {/* Project name */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">
                  Project Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Customer Portal v2"
                  className={clsx(
                    'w-full rounded-lg px-4 py-2.5 text-sm',
                    'bg-white border border-gray-300 text-gray-800 placeholder-gray-400',
                    'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                    'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                  )}
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief description of the project..."
                  rows={2}
                  className={clsx(
                    'w-full rounded-lg px-4 py-2.5 text-sm resize-none',
                    'bg-white border border-gray-300 text-gray-800 placeholder-gray-400',
                    'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                    'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                  )}
                />
              </div>

              {/* Project Type — Internal vs External */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">Project Type</label>
                <select
                  value={projectType}
                  onChange={(e) => setProjectType(e.target.value as NonNullable<Project['projectType']>)}
                  className={clsx(
                    'w-full sm:w-56 rounded-lg px-4 py-2.5 text-sm',
                    'bg-white border border-gray-300 text-gray-800',
                    'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100',
                    'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 cursor-pointer'
                  )}
                >
                  {PROJECT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>

              {/* Company logo */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">
                  Company Logo <span className="text-gray-400 dark:text-slate-500 font-normal">(optional)</span>
                </label>
                <div className="flex items-center gap-3">
                  <div
                    onClick={() => logoInputRef.current?.click()}
                    className={clsx(
                      'w-14 h-14 rounded-xl flex items-center justify-center cursor-pointer overflow-hidden flex-shrink-0 border-2 border-dashed transition-colors',
                      logoDataUrl
                        ? 'border-transparent'
                        : 'border-gray-200 dark:border-slate-700 hover:border-purple-300 dark:hover:border-purple-700/50 bg-gray-50 dark:bg-slate-800/50'
                    )}
                  >
                    {logoDataUrl ? (
                      <img src={logoDataUrl} alt="Logo preview" className="w-full h-full object-cover" />
                    ) : (
                      <Building2 size={20} className="text-gray-300 dark:text-slate-600" />
                    )}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-slate-700/50 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
                      >
                        <ImageIcon size={12} />
                        {logoDataUrl ? 'Change logo' : 'Upload logo'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowImagePicker(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-50 text-purple-600 hover:bg-purple-100 dark:bg-purple-900/20 dark:text-purple-300 dark:hover:bg-purple-900/40 transition-colors"
                      >
                        <ImageIcon size={12} />
                        Choose from library ({mediaItems.length})
                      </button>
                      {logoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setLogoDataUrl(null)}
                          className="text-xs text-gray-400 hover:text-red-500 dark:text-slate-500 dark:hover:text-red-400 transition-colors"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-1">
                      Shown instead of the template icon on this project's cards. Uploaded images are saved to the media library automatically. PNG/JPG, up to 1MB.
                    </p>
                    {logoError && <p className="text-[11px] text-red-500 mt-1">{logoError}</p>}
                  </div>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="sr-only"
                  />
                </div>
              </div>
              <ImagePickerModal isOpen={showImagePicker} onClose={() => setShowImagePicker(false)} onPick={setLogoDataUrl} />

              {/* Project References — optional, collapsed by default so it doesn't clutter the wizard */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowReferences(!showReferences)}
                  className="flex items-center justify-between w-full text-left group"
                >
                  <span className="text-sm font-medium text-gray-700 dark:text-slate-300">
                    Project References <span className="text-gray-400 dark:text-slate-500 font-normal">(optional)</span>
                    {(refAttachments.length + refLinks.length) > 0 && (
                      <span className="ml-1.5 text-xs text-purple-600 dark:text-purple-400 font-normal">
                        {refAttachments.length + refLinks.length} added
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    size={16}
                    className={clsx(
                      'text-gray-400 dark:text-slate-500 group-hover:text-purple-500 transition-transform',
                      showReferences && 'rotate-180'
                    )}
                  />
                </button>
                {showReferences && (
                  <div className="mt-2 p-3 rounded-xl bg-gray-50/50 dark:bg-slate-800/20 border border-gray-200 dark:border-slate-700/50">
                    <ReferencesSection
                      attachments={refAttachments}
                      onAttachmentsChange={setRefAttachments}
                      links={refLinks}
                      onLinksChange={setRefLinks}
                      enablePaste={false}
                      currentUserId={user?.id}
                      currentUserName={user?.name}
                      emptyHint="Add discovery meeting notes, requirements, proposals, wireframes, Figma/GitHub links, and more — before the project is even created"
                    />
                  </div>
                )}
              </div>

              {/* Project Value + Card Display — optional, collapsed by default */}
              <ProjectValueSection
                amount={valueAmount}
                onAmountChange={setValueAmount}
                currency={valueCurrency}
                onCurrencyChange={setValueCurrency}
                visibility={valueVisibility}
                onVisibilityChange={setValueVisibility}
                visibleUserIds={valueVisibleUserIds}
                onVisibleUserIdsChange={setValueVisibleUserIds}
                cardDisplay={cardDisplay}
                onCardDisplayChange={setCardDisplay}
                assignableMembers={assignableMembers}
                expanded={showValueSection}
                onToggleExpanded={() => setShowValueSection(!showValueSection)}
                plannedStart={plannedStart}
                onPlannedStartChange={setPlannedStart}
                plannedCompletion={plannedCompletion}
                onPlannedCompletionChange={setPlannedCompletion}
                projectLeadId={projectLeadId}
                onProjectLeadChange={setProjectLeadId}
              />

              {/* Template cards */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-3">
                  <Sparkles size={14} className="inline mr-1 text-purple-500" />
                  Choose a template (pick as many as you like) — we'll suggest the most practical tasks
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {projectTemplates.map((tmpl) => {
                    const isSelected = selectedTemplates.includes(tmpl.id);
                    return (
                    <button
                      key={tmpl.id}
                      onClick={() => handleSelectTemplate(tmpl.id)}
                      className={clsx(
                        'relative p-4 rounded-xl border-2 text-left transition-all',
                        isSelected
                          ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/20 dark:border-purple-400 shadow-md shadow-purple-500/10'
                          : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600 hover:shadow-sm'
                      )}
                    >
                      {isSelected && (
                        <span className="absolute top-2 right-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 text-white shadow dark:bg-purple-400 dark:text-slate-900">
                          <Check size={12} />
                        </span>
                      )}
                      <span className={clsx(
                        'inline-flex items-center justify-center w-10 h-10 rounded-lg',
                        isSelected
                          ? 'text-purple-600 dark:text-purple-400 bg-purple-100 dark:bg-purple-900/30'
                          : 'text-gray-500 dark:text-slate-400 bg-gray-100 dark:bg-slate-700/50'
                      )}>
                        {getTemplateIcon(tmpl.id)}
                      </span>
                      <h4 className="text-sm font-semibold text-gray-900 dark:text-slate-100 mt-2">{tmpl.name}</h4>
                      <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">{tmpl.description}</p>
                      {tmpl.tasks.length > 0 && (
                        <span className="inline-block mt-2 text-[10px] font-medium text-purple-600 dark:text-purple-400 bg-purple-100 dark:bg-purple-900/30 px-2 py-0.5 rounded-full">
                          {tmpl.tasks.length} suggested tasks
                        </span>
                      )}
                    </button>
                    );
                  })}
                </div>
              </div>

              {/* Product name — only relevant for the Product Sales template */}
              {isProductSales && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <ShoppingCart size={14} className="text-emerald-500" />
                    Product Name <span className="text-gray-400 dark:text-slate-500 font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="e.g. Acme Pro Subscription"
                    className={clsx(
                      'w-full rounded-lg px-4 py-2.5 text-sm',
                      'bg-white border border-gray-300 text-gray-800 placeholder-gray-400',
                      'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                      'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                    )}
                  />
                </div>
              )}

              {/* Next button */}
              <div className="flex justify-end pt-2">
                <button
                  onClick={() => setStep(2)}
                  disabled={!name.trim() || selectedTemplates.length === 0}
                  className={clsx(
                    'px-5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2',
                    'bg-gradient-to-r from-purple-600 to-blue-600 text-white shadow-lg shadow-purple-500/30',
                    'hover:from-purple-700 hover:to-blue-700 transition-all',
                    'disabled:opacity-40 disabled:cursor-not-allowed'
                  )}
                >
                  Next: Select Tasks <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}

          {/* Step 2: Task selection */}
          {step === 2 && (
            <div className="space-y-5">
              {/* One tab per selected template that suggests tasks — every
                  selected template's list is reachable without leaving the
                  step, so you can see both (and all) at once. */}
              {templatesWithTasks.length > 0 && (
                <div className="flex flex-wrap gap-2 pb-1">
                  {templatesWithTasks.map((t) => {
                    const isActive = tabTemplate?.id === t.id;
                    const ticked = t.tasks.filter((_, i) => selectedTasks.has(`${t.id}:${i}`)).length;
                    return (
                      <button
                        key={t.id}
                        onClick={() => setActiveTemplateTab(t.id)}
                        className={clsx(
                          'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
                          isActive
                            ? 'bg-purple-600 border-purple-600 text-white shadow-sm dark:bg-purple-500 dark:border-purple-500'
                            : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-600'
                        )}
                      >
                        <span>{getTemplateIcon(t.id, 12)}</span>
                        {t.name}
                        <span className={clsx('text-[10px] font-semibold', isActive ? 'text-purple-100' : 'text-purple-600 dark:text-purple-400')}>
                          {ticked}/{t.tasks.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Suggested tasks — scoped to the active tab's template */}
              {tabTemplate && tabTemplate.tasks.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-gray-700 dark:text-slate-300 flex items-center gap-2">
                      <Sparkles size={14} className="text-purple-500" />
                      Suggested Tasks for {tabTemplate.name}
                    </h3>
                    <button
                      onClick={() => {
                        const prefix = `${tabTemplate.id}:`;
                        const keys = tabTemplate.tasks.map((_, i) => `${prefix}${i}`);
                        setSelectedTasks((prev) => {
                          const next = new Set(prev);
                          const allTicked = keys.every((k) => next.has(k));
                          keys.forEach((k) => (allTicked ? next.delete(k) : next.add(k)));
                          return next;
                        });
                      }}
                      className="text-xs text-purple-600 dark:text-purple-400 hover:underline"
                    >
                      {tabTemplate.tasks.every((_, i) => selectedTasks.has(`${tabTemplate.id}:${i}`)) ? 'Deselect All' : 'Select All'}
                    </button>
                  </div>
                  <div className="space-y-2">
                    {tabTemplate.tasks.map((task, i) => {
                      const ticked = selectedTasks.has(`${tabTemplate.id}:${i}`);
                      return (
                      <button
                        key={i}
                        onClick={() => toggleTask(tabTemplate.id, i)}
                        className={clsx(
                          'w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-all',
                          ticked
                            ? 'border-purple-300 bg-purple-50/50 dark:border-purple-600/50 dark:bg-purple-900/10'
                            : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600 opacity-60'
                        )}
                      >
                        <div className={clsx(
                          'w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-all',
                          ticked
                            ? 'bg-purple-600 border-purple-600 text-white'
                            : 'border-gray-300 dark:border-slate-600'
                        )}>
                          {ticked && <Check size={12} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-gray-900 dark:text-slate-100">{task.title}</span>
                            <span className={clsx('flex items-center gap-1 text-[10px] font-medium', priorityConfig[task.priority].color)}>
                              <span className={clsx('w-1.5 h-1.5 rounded-full', priorityConfig[task.priority].dot)} />
                              {priorityConfig[task.priority].label}
                            </span>
                          </div>
                          <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{task.description}</p>
                          <div className="flex items-center gap-3 mt-1.5">
                            <span className="text-[10px] text-gray-400 dark:text-slate-500 flex items-center gap-1">
                              <Clock size={10} /> {task.estimatedHours}h
                            </span>
                            <div className="flex gap-1">
                              {task.tags.slice(0, 3).map((tag) => (
                                <span key={tag} className="text-[9px] px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Custom task input */}
              <div>
                <h3 className="text-sm font-semibold text-gray-700 dark:text-slate-300 mb-2 flex items-center gap-2">
                  <Plus size={14} /> Add Custom Tasks
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customTaskInput}
                    onChange={(e) => setCustomTaskInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); addCustomTask(); }
                      if (e.key === 'Escape') setCustomTaskDescription('');
                    }}
                    placeholder="Type a task title and press Enter..."
                    className={clsx(
                      'flex-1 rounded-lg px-4 py-2.5 text-sm',
                      'bg-white border border-gray-300 text-gray-800 placeholder-gray-400',
                      'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                      'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                    )}
                  />
                  <button
                    onClick={addCustomTask}
                    className="px-3 py-2.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-gray-600 dark:text-slate-300 transition-colors"
                  >
                    <Plus size={16} />
                  </button>
                </div>
                {/* Description field — shown once a title has been typed */}
                {customTaskInput.trim() && (
                  <div className="mt-2">
                    <textarea
                      value={customTaskDescription}
                      onChange={(e) => setCustomTaskDescription(e.target.value)}
                      rows={2}
                      placeholder="Task description (optional)…"
                      className={clsx(
                        'w-full rounded-lg px-4 py-2.5 text-sm resize-none',
                        'bg-white border border-gray-200 text-gray-800 placeholder-gray-400',
                        'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                        'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                      )}
                    />
                  </div>
                )}
                {customTasks.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {customTasks.map((ct, i) => (
                      <div key={i} className="flex items-start gap-2 p-2.5 rounded-lg bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
                        <div className="w-5 h-5 rounded-md bg-purple-600 text-white flex items-center justify-center flex-shrink-0 mt-0.5">
                          <Check size={12} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-sm text-gray-800 dark:text-slate-200">{ct.title}</span>
                          {ct.description && (
                            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{ct.description}</p>
                          )}
                        </div>
                        <button onClick={() => removeCustomTask(i)} className="text-gray-400 hover:text-red-500 transition-colors flex-shrink-0">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Next button */}
              <div className="flex justify-between pt-2">
                <span className="text-xs text-gray-400 dark:text-slate-500 self-center">
                  {selectedTasks.size + customTasks.length} tasks selected
                </span>
                <button
                  onClick={() => setStep(3)}
                  disabled={selectedTasks.size + customTasks.length === 0}
                  className={clsx(
                    'px-5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2',
                    'bg-gradient-to-r from-purple-600 to-blue-600 text-white shadow-lg shadow-purple-500/30',
                    'hover:from-purple-700 hover:to-blue-700 transition-all',
                    'disabled:opacity-40 disabled:cursor-not-allowed'
                  )}
                >
                  Next: Assign Tasks <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Assign tasks to members */}
          {step === 3 && (
            <div className="space-y-5">
              <p className="text-sm text-gray-500 dark:text-slate-400">
                Assign tasks to team members. You can also leave them unassigned and assign later.
              </p>

              {/* Project Lead — same value as the "Project Planning" section,
                  surfaced here so it can be picked at the moment tasks are
                  being handed out ("assigning things to everyone"). */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
                <span className="text-sm font-medium text-amber-800 dark:text-amber-300 whitespace-nowrap inline-flex items-center gap-1.5">
                  <Crown size={14} className="text-amber-500" /> Project Lead
                </span>
                <select
                  value={projectLeadId}
                  onChange={(e) => setProjectLeadId(e.target.value)}
                  className={clsx(
                    'flex-1 rounded-lg px-3 py-1.5 text-sm',
                    'bg-white border border-amber-300 text-gray-800',
                    'dark:bg-slate-900/40 dark:border-amber-700 dark:text-slate-100',
                    'focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20'
                  )}
                >
                  <option value="">No lead assigned</option>
                  {assignableMembers.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>

              {/* Bulk-assign all tasks to one or more people */}
              <div className="flex items-center gap-3 p-3 rounded-xl bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800">
                <span className="text-sm font-medium text-purple-700 dark:text-purple-300 whitespace-nowrap">Assign all to</span>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const val = e.target.value;
                    const bulk: Record<string, string> = {};
                    selectedTemplateObjects.forEach((tmpl) => {
                      if (tmpl.id === 'custom') return;
                      tmpl.tasks.forEach((_, i) => {
                        const k = `${tmpl.id}:${i}`;
                        if (selectedTasks.has(k)) bulk[k] = val;
                      });
                    });
                    customTasks.forEach((_, i) => { bulk[`custom:${i}`] = val; });
                    setAssignments(val ? bulk : {});
                  }}
                  className={clsx(
                    'flex-1 rounded-lg px-3 py-1.5 text-sm',
                    'bg-white border border-purple-300 text-gray-800',
                    'dark:bg-slate-700 dark:border-purple-600 dark:text-slate-100',
                    'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                  )}
                >
                  <option value="">— pick a member —</option>
                  {assignableMembers.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                {/* Template tasks — one group per selected template */}
                {selectedTemplateObjects.filter((tmpl) => tmpl.id !== 'custom').map((tmpl) =>
                  tmpl.tasks.map((task, i) => {
                    const key = `${tmpl.id}:${i}`;
                    if (!selectedTasks.has(key)) return null;
                    return (
                    <div key={key} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 rounded-xl bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-slate-100 truncate">{task.title}</p>
                        <span className="flex items-center gap-2">
                          <span className={clsx('text-[10px] font-medium', priorityConfig[task.priority].color)}>
                            {priorityConfig[task.priority].label}
                          </span>
                          <span className="text-[10px] text-gray-400 dark:text-slate-500">{tmpl.name}</span>
                        </span>
                      </div>
                      <select
                        value={assignments[key] || ''}
                        onChange={(e) => setAssignments({ ...assignments, [key]: e.target.value })}
                        className={clsx(
                          'rounded-lg px-3 py-2 sm:py-1.5 text-sm sm:text-xs w-full sm:w-44',
                          'bg-white border border-gray-300 text-gray-800',
                          'dark:bg-slate-700 dark:border-slate-600 dark:text-slate-100',
                          'focus:outline-none focus:border-purple-500'
                        )}
                      >
                        <option value="">Unassigned</option>
                        {assignableMembers.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    );
                  })
                )}

                {/* Custom tasks */}
                {customTasks.map((ct, i) => (
                  <div key={`c-${i}`} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 rounded-xl bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-slate-100 truncate">{ct.title}</p>
                      <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">Medium</span>
                    </div>
                    <select
                      value={assignments[`custom:${i}`] || ''}
                      onChange={(e) => setAssignments({ ...assignments, [`custom:${i}`]: e.target.value })}
                      className={clsx(
                        'rounded-lg px-3 py-2 sm:py-1.5 text-sm sm:text-xs w-full sm:w-44',
                        'bg-white border border-gray-300 text-gray-800',
                        'dark:bg-slate-700 dark:border-slate-600 dark:text-slate-100',
                        'focus:outline-none focus:border-purple-500'
                      )}
                    >
                      <option value="">Unassigned</option>
                      {assignableMembers.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Create button */}
              <div className="flex justify-between pt-4 border-t border-gray-200 dark:border-slate-700/50">
                <span className="text-xs text-gray-400 dark:text-slate-500 self-center">
                  {Object.values(assignments).filter(Boolean).length} of {selectedTasks.size + customTasks.length} assigned
                </span>
                <button
                  onClick={handleCreate}
                  className={clsx(
                    'px-6 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2',
                    'bg-gradient-to-r from-purple-600 to-blue-600 text-white shadow-lg shadow-purple-500/30',
                    'hover:from-purple-700 hover:to-blue-700 transition-all'
                  )}
                >
                  <FolderKanban size={16} /> Create Project
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ── Industry / template extra suggestions (beyond the template defaults) ──
const industrySuggestions: Record<string, { title: string; description: string; priority: 'low' | 'medium' | 'high' | 'urgent'; estimatedHours: number; tags: string[] }[]> = {
  'web-app': [
    { title: 'Performance optimization', description: 'Audit and optimize load times, bundle size, and rendering', priority: 'medium', estimatedHours: 8, tags: ['performance', 'frontend'] },
    { title: 'SEO & meta tags setup', description: 'Configure meta tags, Open Graph, and structured data', priority: 'low', estimatedHours: 4, tags: ['seo', 'marketing'] },
    { title: 'Error boundary & fallback UI', description: 'Add error boundaries and graceful fallback states', priority: 'medium', estimatedHours: 4, tags: ['frontend', 'quality'] },
    { title: 'Internationalization (i18n)', description: 'Add multi-language support with translation files', priority: 'low', estimatedHours: 10, tags: ['i18n', 'frontend'] },
    { title: 'Analytics integration', description: 'Set up Google Analytics, Mixpanel, or PostHog', priority: 'medium', estimatedHours: 4, tags: ['analytics', 'tracking'] },
    { title: 'Security audit', description: 'Review for XSS, CSRF, SQL injection, and other vulnerabilities', priority: 'high', estimatedHours: 8, tags: ['security', 'audit'] },
  ],
  'mobile-app': [
    { title: 'Biometric authentication', description: 'Add Face ID / fingerprint login support', priority: 'medium', estimatedHours: 6, tags: ['security', 'mobile'] },
    { title: 'In-app purchases', description: 'Implement subscription or one-time purchase flows', priority: 'medium', estimatedHours: 12, tags: ['monetization', 'mobile'] },
    { title: 'Analytics & crash reporting', description: 'Integrate Firebase Analytics and Crashlytics', priority: 'high', estimatedHours: 4, tags: ['analytics', 'mobile'] },
    { title: 'Accessibility (a11y)', description: 'Ensure VoiceOver/TalkBack support and accessibility labels', priority: 'medium', estimatedHours: 6, tags: ['a11y', 'mobile'] },
    { title: 'App performance profiling', description: 'Profile and optimize startup time, memory, and battery', priority: 'medium', estimatedHours: 6, tags: ['performance', 'mobile'] },
    { title: 'Deep linking setup', description: 'Configure universal links and deep link routing', priority: 'low', estimatedHours: 4, tags: ['navigation', 'mobile'] },
  ],
  'marketing': [
    { title: 'Influencer outreach', description: 'Identify and reach out to relevant industry influencers', priority: 'medium', estimatedHours: 8, tags: ['outreach', 'marketing'] },
    { title: 'Press release & PR', description: 'Draft and distribute press release to media outlets', priority: 'medium', estimatedHours: 6, tags: ['pr', 'marketing'] },
    { title: 'Video production', description: 'Script, shoot, and edit promotional video content', priority: 'medium', estimatedHours: 16, tags: ['video', 'content'] },
    { title: 'Paid ads management', description: 'Set up and manage Google Ads, Meta Ads campaigns', priority: 'high', estimatedHours: 10, tags: ['ads', 'marketing'] },
    { title: 'Customer testimonials', description: 'Collect and format customer success stories and reviews', priority: 'low', estimatedHours: 6, tags: ['content', 'social-proof'] },
  ],
  'api-service': [
    { title: 'Load testing', description: 'Run stress tests with k6 or Artillery to find bottlenecks', priority: 'high', estimatedHours: 6, tags: ['testing', 'performance'] },
    { title: 'Caching layer', description: 'Implement Redis caching for frequently accessed data', priority: 'medium', estimatedHours: 8, tags: ['performance', 'backend'] },
    { title: 'Webhook system', description: 'Build webhook dispatch and retry mechanism for events', priority: 'medium', estimatedHours: 10, tags: ['api', 'events'] },
    { title: 'API versioning strategy', description: 'Implement URL or header-based API versioning', priority: 'low', estimatedHours: 4, tags: ['api', 'architecture'] },
    { title: 'Health check endpoints', description: 'Add /health and /ready endpoints for monitoring', priority: 'medium', estimatedHours: 2, tags: ['devops', 'monitoring'] },
  ],
  'design-system': [
    { title: 'Animation library', description: 'Define motion tokens and reusable animation components', priority: 'low', estimatedHours: 8, tags: ['animation', 'ui'] },
    { title: 'Icon library', description: 'Curate and package a consistent icon set', priority: 'medium', estimatedHours: 6, tags: ['icons', 'design'] },
    { title: 'Design token export', description: 'Export tokens to CSS variables, Tailwind, and Figma', priority: 'medium', estimatedHours: 6, tags: ['tokens', 'tooling'] },
    { title: 'Changelog & versioning', description: 'Set up semantic versioning and changelog generation', priority: 'low', estimatedHours: 4, tags: ['documentation', 'process'] },
    { title: 'Visual regression tests', description: 'Set up Chromatic or Percy for visual diff testing', priority: 'medium', estimatedHours: 6, tags: ['testing', 'qa'] },
  ],
  'training': [
    { title: 'Mentorship pairing program', description: 'Match learners with experienced mentors for guided support', priority: 'medium', estimatedHours: 6, tags: ['mentorship', 'support'] },
    { title: 'Certification & badge design', description: 'Create digital badges and certificates for course completion', priority: 'low', estimatedHours: 4, tags: ['certification', 'design'] },
    { title: 'Microlearning content', description: 'Create bite-sized learning modules for mobile consumption', priority: 'medium', estimatedHours: 10, tags: ['content', 'mobile'] },
    { title: 'Feedback survey setup', description: 'Build post-training satisfaction and effectiveness surveys', priority: 'low', estimatedHours: 3, tags: ['feedback', 'evaluation'] },
    { title: 'Compliance tracking', description: 'Track mandatory training completion and regulatory compliance', priority: 'high', estimatedHours: 6, tags: ['compliance', 'reporting'] },
    { title: 'Gamification elements', description: 'Add leaderboards, points, and streaks to boost engagement', priority: 'low', estimatedHours: 8, tags: ['gamification', 'engagement'] },
  ],
  'services': [
    { title: 'Risk register & mitigation', description: 'Identify project risks, assign owners, and plan mitigations', priority: 'high', estimatedHours: 4, tags: ['risk', 'planning'] },
    { title: 'Change request process', description: 'Define scope change workflow, approval gates, and impact assessment', priority: 'medium', estimatedHours: 4, tags: ['process', 'governance'] },
    { title: 'Weekly status reports', description: 'Set up recurring client status reports with progress and blockers', priority: 'medium', estimatedHours: 2, tags: ['reporting', 'client'] },
    { title: 'SLA & support agreement', description: 'Define post-delivery support levels, response times, and escalation', priority: 'medium', estimatedHours: 6, tags: ['support', 'sla'] },
    { title: 'Client satisfaction survey', description: 'Create and distribute NPS or CSAT survey at project milestones', priority: 'low', estimatedHours: 3, tags: ['feedback', 'client'] },
    { title: 'Post-project case study', description: 'Document outcomes, metrics, and testimonials for portfolio', priority: 'low', estimatedHours: 6, tags: ['marketing', 'documentation'] },
  ],
};

// ── Project Detail View ────────────────────────────────────────────────
const ProjectDetail: React.FC<{ projectId: string; onBack: () => void }> = ({ projectId, onBack }) => {
  const { getProjectById, updateProject, assignProjectTask, assignAllProjectTasks, setProjectTaskAssignees, removeProjectTask, addProjectTask, updateProjectTask, linkProjectTask } = useProjectStore();
  const { addTask, tasks: boardTasks } = useTaskStore();
  const { isAdmin, isManager } = useUserStore();
  const currentUserId = useUserStore((s) => s.user?.id);
  const currentUserName = useUserStore((s) => s.user?.name || '');
  const assignableMembers = useUserStore((s) => s.assignableMembers);
  const { addNotification } = useNotificationStore();
  const { addToast } = useToastStore();
  const { conversations, dockChat } = useChatStore();
  const canManage = isAdmin() || isManager();
  const project = getProjectById(projectId);

  const openDmChat = (userId: string) => {
    const dm = conversations.find((c) => c.type === 'dm' && c.participants.some((p) => p.userId === userId));
    if (dm) dockChat(dm.id);
  };
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDescription, setNewTaskDescription] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [removeTaskConfirm, setRemoveTaskConfirm] = useState<{ id: string; title: string } | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTaskValues, setEditingTaskValues] = useState<{ title: string; description: string; priority: string; estimatedHours: number; tags: string }>({ title: '', description: '', priority: 'medium', estimatedHours: 4, tags: '' });
  const suggestionRef = React.useRef<HTMLDivElement>(null);
  const addTaskInputRef = React.useRef<HTMLInputElement>(null);
  const keepMockData = useSettingsStore((s) => s.keepMockData);
  const [valueInfo, setValueInfo] = useState<{ value: number | null; currency: string | null } | null>(null);
  const [valueHistory, setValueHistory] = useState<Array<Record<string, any>> | null>(null);
  const [showValueHistory, setShowValueHistory] = useState(false);
  // 1) Inline edit — project name + description (admin/manager only)
  const [isEditingProject, setIsEditingProject] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  // 4) Change project lead — dropdown picks from team members
  const [showLeadPicker, setShowLeadPicker] = useState(false);
  // 6) Support & Maintenance — handover modal (mark-complete prompt + change later)
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [supportOwnerIds, setSupportOwnerIds] = useState<string[]>([]);
  const [supportSkip, setSupportSkip] = useState(false);
  const [completionSupportUntil, setCompletionSupportUntil] = useState('');
  const [completionHostingUntil, setCompletionHostingUntil] = useState('');
  // 5) Template tabs — 'all' or a specific templateId
  const [activeTemplateTab, setActiveTemplateTab] = useState<string>('all');
  // Assign-all (multi): pick 1..N people, every task gets the full set
  const [showAssignAll, setShowAssignAll] = useState(false);
  const [assignAllId, setAssignAllId] = useState('');

  // Hooks must run unconditionally — the original `if (!project) return null`
  // below used to sit above these effects. `project` is captured from the
  // store on every render, so guarding the bodies with `if (!project) return`
  // is equivalent and keeps the hook order stable.

  if (!project) return null;

  const assignedCount = project.tasks.filter((t) => getAssigneeIds(t).length > 0).length;
  const totalHours = project.tasks.reduce((sum, t) => sum + t.estimatedHours, 0);
  const sc = statusConfig[project.status];
  const taskStats = getProjectTaskStats(project, boardTasks);
  const timeProgress = getProjectTimeProgress(project);
  const pace = getProjectPace(project, boardTasks);

  // Auto-update project status based on linked board task progress
  useEffect(() => {
    if (!project || project.tasks.length === 0) return;
    const linked = project.tasks
      .map((t) => {
        if (t.linkedTaskId) return boardTasks.find((bt) => bt.id === t.linkedTaskId);
        const titleKey = t.title.trim().toLowerCase();
        return boardTasks.find((bt) => bt.projectId === project.id && (bt.title || '').trim().toLowerCase() === titleKey);
      })
      .filter(Boolean) as typeof boardTasks;
    if (linked.length === 0) return;
    const allCompleted = linked.every((t) => t.status === 'completed');
    const anyActive = linked.some((t) => t.status === 'in-progress' || t.status === 'review');
    const derived = allCompleted ? 'completed' : anyActive ? 'active' : project.status === 'on-hold' ? 'on-hold' : linked.length > 0 ? 'planning' : project.status;
    if (derived !== project.status) updateProject(project.id, { status: derived as any }, false);
  }, [boardTasks, project?.tasks, project?.id]);

  // ── Backfill task.templateId for legacy rows ──
  // Tasks created before task-level templateId existed have it NULL, so
  // template tabs can't group them. Infer the template by title from the
  // template/industry task lists and persist it via updateProjectTask.
  const templateBackfillRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!project) return;
    for (const pt of project.tasks) {
      if (pt.templateId) continue;
      if (templateBackfillRef.current.has(pt.id)) continue;
      const titleKey = pt.title.trim().toLowerCase();
      let found: string | null = null;
      for (const tmpl of projectTemplates) {
        if (tmpl.tasks.some((t) => t.title.trim().toLowerCase() === titleKey)) { found = tmpl.id; break; }
      }
      if (!found) {
        for (const [tid, suggestions] of Object.entries(industrySuggestions)) {
          if (suggestions.some((t) => t.title.trim().toLowerCase() === titleKey)) { found = tid; break; }
        }
      }
      if (found) {
        templateBackfillRef.current.add(pt.id);
        updateProjectTask(project.id, pt.id, { templateId: found } as any);
      }
    }
    // Promote discovered task-level templates into the project-level list
    // so the next load shows tabs immediately without waiting for backfill.
    const discoveredIds = [
      ...new Set(
        project.tasks
          .map((t) => t.templateId)
          .filter((id): id is string => !!id && id !== 'custom'),
      ),
    ];
    const currentDeclared = project.templateIds && project.templateIds.length > 0 ? project.templateIds : [project.templateId];
    const mergedIds = [...new Set([...currentDeclared.filter((id) => id && id !== 'custom'), ...discoveredIds])];
    if (mergedIds.length > currentDeclared.length) {
      updateProject(project.id, { templateIds: mergedIds } as any, false);
    }
  }, [project?.tasks, project?.id]);

  // ── Backfill linked_task_id for legacy rows ──
  // linkProjectTask was never called when a task was added to the board, so
  // existing rows in the DB have linked_task_id NULL and progress read 0%.
  // Once per render, link any unlinked project task to the board task with
  // the same projectId + title (case-insensitive) — afterwards the live
  // progress widget reads it directly. Persisted via updateProjectTask.
  const backfillRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!project) return;
    for (const pt of project.tasks) {
      if (pt.linkedTaskId) continue;
      if (backfillRef.current.has(pt.id)) continue;
      const match = boardTasks.find(
        (bt) => bt.projectId === project.id && bt.title.trim().toLowerCase() === pt.title.trim().toLowerCase(),
      );
      if (match) {
        backfillRef.current.add(pt.id);
        linkProjectTask(project.id, pt.id, match.id);
      }
    }
  }, [boardTasks, project?.tasks, project?.id]);

  // Project Value is never in the bulk project object — fetch it via the
  // authorized get_project_value() RPC. History is only ever fetched for
  // managers/admins (the same audience already allowed to edit the value),
  // matching how the edit trigger is already permission-gated in the UI.
  useEffect(() => {
    if (!project) return;
    let cancelled = false;
    projectDb.getValue(project.id, keepMockData).then((res) => { if (!cancelled) setValueInfo(res); });
    if (canManage) {
      projectValueHistoryDb.fetchForProject(project.id, keepMockData).then((rows) => { if (!cancelled) setValueHistory(rows); });
    }
    return () => { cancelled = true; };
  }, [project?.id, keepMockData, canManage]);

  // Keep the edit form in sync when the project changes (e.g. after save)
  useEffect(() => {
    if (project) {
      setEditName(project.name);
      setEditDescription(project.description || '');
    }
  }, [project?.id]);

  // Build suggestions: template tasks + industry tasks that haven't been added yet
  const existingTitles = new Set(project.tasks.map((t) => t.title.toLowerCase()));
  const template = projectTemplates.find((t) => t.id === project.templateId);
  const templateTasks = template?.tasks || [];
  const extraTasks = industrySuggestions[project.templateId] || [];
  const allSuggestions = [
    ...templateTasks.map((t) => ({ ...t, source: 'template' as const })),
    ...extraTasks.map((t) => ({ ...t, source: 'industry' as const })),
  ].filter((t) => !existingTitles.has(t.title.toLowerCase()));

  const filteredSuggestions = newTaskTitle.trim()
    ? allSuggestions.filter((s) =>
        s.title.toLowerCase().includes(newTaskTitle.toLowerCase()) ||
        s.tags.some((tag) => tag.toLowerCase().includes(newTaskTitle.toLowerCase()))
      )
    : allSuggestions;

  const handleSelectSuggestion = (s: typeof allSuggestions[0]) => {
    addProjectTask(projectId, {
      title: s.title,
      description: s.description,
      priority: s.priority,
      estimatedHours: s.estimatedHours,
      tags: s.tags,
      order: project.tasks.length + 1,
      templateId: project.templateId,
    });
    setNewTaskTitle('');
    setShowSuggestions(false);
  };

  const handleAddTaskToProject = () => {
    if (!newTaskTitle.trim()) return;
    addProjectTask(projectId, {
      title: newTaskTitle.trim(),
      description: newTaskDescription.trim(),
      priority: 'medium',
      estimatedHours: 4,
      tags: [],
      order: project.tasks.length + 1,
      templateId: null,
    });
    setNewTaskTitle('');
    setNewTaskDescription('');
    setShowAddTask(false);
    setShowSuggestions(false);
  };

  const handleCreateActualTask = (pt: ProjectTask) => {
    // Create a real task in the taskStore linked to this project task.
    // Generate the id ourselves (forcedId) so we can deep-link the
    // notifications below to this exact task instead of the generic list.
    const newTaskId = uuidv4();
    const ptAssigneeIds = getAssigneeIds(pt);
    addTask({
      title: pt.title,
      description: pt.description,
      status: 'todo',
      priority: pt.priority,
      assignedTo: pt.assignedTo,
      assignedToIds: ptAssigneeIds.length > 0 ? ptAssigneeIds : undefined,
      estimatedHours: pt.estimatedHours,
      tags: pt.tags,
      progress: 0,
      projectId: project.id,
    }, newTaskId);
    // Link the project task back to this board task so progress shows live.
    linkProjectTask(project.id, pt.id, newTaskId);

    // Notify the current user that the task was added
    addNotification({
      userId: currentUserId || '',
      type: 'task-assigned',
      title: 'Task added to board',
      message: `"${pt.title}" has been added to your Tasks board from ${project.name}`,
      read: false,
      actionUrl: `#tasks?taskId=${newTaskId}`,
      taskId: newTaskId,
    });

    // If an admin/manager added a task for someone else, notify every other assignee too
    for (const recipientId of ptAssigneeIds.filter((id) => id !== currentUserId)) {
      addNotification({
        userId: recipientId,
        type: 'task-assigned',
        title: 'New task on your board',
        message: `${currentUserName.split(' ')[0]} added "${pt.title}" to your Tasks board from ${project.name}`,
        read: false,
        actionUrl: `#tasks?taskId=${newTaskId}`,
        taskId: newTaskId,
      });
    }

    // Show toast confirmation
    addToast({
      type: 'success',
      title: 'Task added to board',
      message: `"${pt.title}" is now on your Tasks board`,
      duration: 5000,
    });
  };

  // ── Inline project edit (1) ──
  const handleSaveProjectEdit = () => {
    if (!canManage) return;
    if (!editName.trim()) return;
    updateProject(project.id, { name: editName.trim(), description: editDescription.trim() });
    setIsEditingProject(false);
    addToast({ type: 'success', title: 'Project updated', message: 'Changes saved.', duration: 3500 });
  };

  // ── Change project lead (4) ──
  const handleChangeLead = (leadId: string) => {
    if (!canManage) return;
    updateProject(project.id, { projectLeadId: leadId || undefined });
    setShowLeadPicker(false);
    addToast({ type: 'success', title: 'Project lead updated', message: leadId ? 'New lead assigned.' : 'Lead cleared.', duration: 3500 });
  };

  // ── Completion + support handover (6) ──
  const supportNames = (ids: string[]) =>
    ids.map((id) => assignableMembers.find((m) => m.id === id)?.name).filter(Boolean).join(', ');

  const handleCompleteWithHandover = () => {
    if (!canManage) return;
    if (supportOwnerIds.length === 0 && !supportSkip) return;
    const names = supportNames(supportOwnerIds);
    updateProject(project.id, {
      status: 'completed' as any,
      supportUntil: completionSupportUntil ? new Date(completionSupportUntil) : undefined,
      hostingUntil: completionHostingUntil ? new Date(completionHostingUntil) : undefined,
      supportOwnerId: supportOwnerIds[0],
      supportOwnerIds,
    });
    setShowSupportModal(false);
    setSupportSkip(false);
    addToast({
      type: 'success',
      title: 'Project completed',
      message: names ? `${project.name} marked Completed and handed over to ${names} for Support.` : `${project.name} marked Completed.`,
      duration: 4500,
    });
  };

  const handleSaveSupportOwner = () => {
    if (!canManage) return;
    if (supportOwnerIds.length === 0 && !supportSkip) return;
    const names = supportNames(supportOwnerIds);
    updateProject(project.id, {
      supportUntil: completionSupportUntil ? new Date(completionSupportUntil) : undefined,
      hostingUntil: completionHostingUntil ? new Date(completionHostingUntil) : undefined,
      supportOwnerId: supportOwnerIds[0],
      supportOwnerIds,
    });
    setShowSupportModal(false);
    setSupportSkip(false);
    addToast({
      type: 'success',
      title: 'Support owner updated',
      message: names ? `${names} notified of the handover.` : 'Support owner cleared.',
      duration: 3500,
    });
  };

  const handleStatusChange = (next: string) => {
    if (!canManage) return;
    if (next === 'completed') {
      // Ask for the project end dates up front so the card can count down.
      setCompletionSupportUntil(toDateInputValue(project.supportUntil));
      setCompletionHostingUntil(toDateInputValue(project.hostingUntil));
      setSupportOwnerIds(getSupportOwnerIds(project));
      setSupportSkip(false);
      setShowSupportModal(true);
      return;
    }
    updateProject(project.id, { status: next as any });
  };

  const openSupportModal = () => {
    setCompletionSupportUntil(toDateInputValue(project.supportUntil));
    setCompletionHostingUntil(toDateInputValue(project.hostingUntil));
    setSupportOwnerIds(getSupportOwnerIds(project));
    setSupportSkip(false);
    setShowSupportModal(true);
  };

  // ── Template tab grouping (5) ──
  // Tabs come from the DISTINCT templateIds present on the tasks themselves
  // (merged with the project's stored templateIds). This matters for
  // projects created BEFORE task-level templateId existed (templateId is
  // NULL on all their tasks): the project-level list alone collapses to
  // [templateId] and would hide tabs entirely — e.g. "X Spark Website
  // Redev". The backfill effect below tags legacy tasks by title, after
  // which they group correctly without re-creating the project.
  const sortedTasks = [...project.tasks].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const declaredTemplateIds = (project.templateIds && project.templateIds.length > 0 ? project.templateIds : [project.templateId]).filter((id) => id && id !== 'custom');
  const taskTemplateIds = [...new Set(sortedTasks.map((t) => t.templateId).filter((id): id is string => !!id && id !== 'custom'))];
  // Union: stored list first, then any task-level ids not yet listed
  const templateIds = [...new Set([...declaredTemplateIds, ...taskTemplateIds])];
  const countByTemplate = (tid: string) => sortedTasks.filter((t) => t.templateId === tid).length;
  const visibleTasks = activeTemplateTab === 'all' ? sortedTasks : sortedTasks.filter((t) => t.templateId === activeTemplateTab);
  const effectiveTasks = activeTemplateTab === 'all' || visibleTasks.length > 0 ? visibleTasks : sortedTasks;
  const effectiveTab = activeTemplateTab === 'all' || visibleTasks.length > 0 ? activeTemplateTab : 'all';

  return (
    <div className="space-y-6">
      {/* Back + Header */}
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <button onClick={onBack} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors">
            <ArrowLeft size={20} className="text-gray-500 dark:text-slate-400" />
          </button>
          <span className="text-sm text-gray-400 dark:text-slate-500">Back to Projects</span>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl text-purple-600 dark:text-purple-400 bg-purple-100 dark:bg-purple-900/30 flex-shrink-0">
              {getTemplateIcon(project.templateId, 28)}
            </span>
            <div className="min-w-0 flex-1">
              {isEditingProject && canManage ? (
                <div className="space-y-2 min-w-64">
                  <input
                    autoFocus
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSaveProjectEdit(); if (e.key === 'Escape') { setIsEditingProject(false); setEditName(project.name); setEditDescription(project.description || ''); } }}
                    placeholder="Project name"
                    className={clsx(
                      'w-full px-3 py-2 rounded-xl text-base font-bold border',
                      'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                      'border-gray-200 dark:border-slate-600 placeholder-gray-400',
                      'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
                    )}
                  />
                  <textarea
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSaveProjectEdit(); if (e.key === 'Escape') { setIsEditingProject(false); setEditName(project.name); setEditDescription(project.description || ''); } }}
                    rows={2}
                    placeholder="Project description / brief (optional)"
                    className={clsx(
                      'w-full px-3 py-2 rounded-xl text-sm border resize-none',
                      'bg-white dark:bg-slate-700 text-gray-700 dark:text-slate-200',
                      'border-gray-200 dark:border-slate-600 placeholder-gray-400',
                      'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
                    )}
                  />
                  <div className="flex gap-2">
                    <button onClick={() => { setIsEditingProject(false); setEditName(project.name); setEditDescription(project.description || ''); }} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600 transition-colors">Cancel</button>
                    <button onClick={handleSaveProjectEdit} disabled={!editName.trim()} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-purple-600 to-blue-600 text-white hover:from-purple-700 hover:to-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all">Save</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start gap-2">
                    <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-slate-100">{project.name}</h1>
                    {canManage && (
                      <button
                        onClick={() => { setEditName(project.name); setEditDescription(project.description || ''); setIsEditingProject(true); }}
                        title="Edit project name & description"
                        className="p-1.5 rounded-lg text-gray-300 hover:text-purple-600 hover:bg-purple-50 dark:text-slate-600 dark:hover:text-purple-400 dark:hover:bg-purple-900/20 transition-colors mt-0.5"
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                  </div>
                </>
              )}
              {project.productName && (
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 mt-0.5 flex items-center gap-1">
                  <ShoppingCart size={11} /> {project.productName}
                </p>
              )}
              {!isEditingProject && project.description && (
                <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">{project.description}</p>
              )}
              <div className="flex items-center flex-wrap gap-2 mt-2 text-[11px] text-gray-400 dark:text-slate-500">
                <span>Created {new Date(project.createdAt).toLocaleDateString()}</span>
                <span>&middot;</span>
                <span className="capitalize">{project.templateId.replace('-', ' ')} template</span>
                {project.templateIds && project.templateIds.length > 1 && (
                  <>
                    <span>&middot;</span>
                    <span>+ {project.templateIds.length - 1} more template{project.templateIds.length - 1 !== 1 ? 's' : ''}</span>
                  </>
                )}
                {project.projectType && (
                  <>
                    <span>&middot;</span>
                    <span className="capitalize">{project.projectType}</span>
                  </>
                )}
                {(() => {
                  const lead = project.projectLeadId
                    ? assignableMembers.find((m) => m.id === project.projectLeadId)
                    : undefined;
                  if (!lead) return null;
                  return (
                    <>
                      <span>&middot;</span>
                      <span className="inline-flex items-center gap-1">
                        <Crown size={11} className="text-amber-500" />
                        Project Lead: <span className="font-medium text-gray-700 dark:text-slate-300">{lead.name}</span>
                      </span>
                    </>
                  );
                })()}
                {(() => {
                  const ids = getSupportOwnerIds(project);
                  if (ids.length === 0) return null;
                  return (
                    <>
                      <span>&middot;</span>
                      <span className="inline-flex items-center gap-1">
                        <HeartHandshake size={11} className="text-teal-500" />
                        Support: <span className="font-medium text-teal-700 dark:text-teal-300">{supportNames(ids)}</span>
                      </span>
                    </>
                  );
                })()}
                {project.plannedStartDate && project.plannedCompletionDate && (
                  <>
                    <span>&middot;</span>
                    <span>Planned {new Date(project.plannedStartDate).toLocaleDateString()} – {new Date(project.plannedCompletionDate).toLocaleDateString()}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-shrink-0 flex-wrap">
            {renderProjectLogo(project, 'w-11 h-11')}
            <span className={clsx('px-3 py-1 rounded-full text-xs font-semibold', sc.bg, sc.color)}>
              {sc.label}
            </span>
            {canManage && project.status !== 'support' && project.status !== 'completed' && (
              <button
                onClick={openSupportModal}
                className={clsx(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
                  'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600'
                )}
              >
                Mark Completed
              </button>
            )}
            {canManage && project.status === 'completed' && getSupportOwnerIds(project).length === 0 && (
              <button
                onClick={openSupportModal}
                className={clsx(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
                  'bg-teal-100 text-teal-700 hover:bg-teal-200 dark:bg-teal-900/30 dark:text-teal-300 dark:hover:bg-teal-900/50'
                )}
              >
                <HeartHandshake size={12} className="inline mr-1 -mt-0.5" /> Assign Support Owner
              </button>
            )}
            {canManage && (
              <select
                value={project.status}
                onChange={(e) => handleStatusChange(e.target.value)}
                className={clsx(
                  'rounded-lg px-3 py-2 sm:py-1.5 text-sm sm:text-xs flex-1 sm:flex-none',
                  'bg-white border border-gray-300 text-gray-800',
                  'dark:bg-slate-700 dark:border-slate-600 dark:text-slate-100',
                  'focus:outline-none focus:border-purple-500'
                )}
              >
                <option value="planning">Planning</option>
                <option value="active">Active</option>
                <option value="on-hold">On Hold</option>
                <option value="completed">Completed</option>
              </select>
            )}
          </div>
        </div>

        {/* Project Lead — reassign (admin/manager) + Support owner display */}
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-slate-400">
              <Crown size={12} className="text-amber-500" /> Project Lead
            </span>
            <select
              value={project.projectLeadId || ''}
              onChange={(e) => handleChangeLead(e.target.value)}
              className={clsx(
                'rounded-lg px-3 py-1.5 text-xs',
                'bg-white border border-gray-300 text-gray-800',
                'dark:bg-slate-700 dark:border-slate-600 dark:text-slate-100',
                'focus:outline-none focus:border-purple-500 cursor-pointer'
              )}
            >
              <option value="">No lead assigned</option>
              {assignableMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            {(() => {
              const ids = getSupportOwnerIds(project);
              return (
                <>
                  <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-slate-400 ml-2">
                    <HeartHandshake size={12} className="text-teal-500" /> Support & Maintenance
                  </span>
                  <span className="text-xs font-medium text-gray-700 dark:text-slate-300">
                    {ids.length > 0 ? supportNames(ids) : <span className="text-gray-400 dark:text-slate-500 italic">Not assigned</span>}
                  </span>
                  <button
                    onClick={openSupportModal}
                    className="text-xs font-medium text-purple-600 hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-300 hover:underline"
                  >
                    Change
                  </button>
                </>
              );
            })()}
          </div>
        )}
        {!canManage && getSupportOwnerIds(project).length > 0 && (
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-slate-400">
            <HeartHandshake size={12} className="text-teal-500" />
            Support & Maintenance: <span className="font-medium text-teal-700 dark:text-teal-300">{supportNames(getSupportOwnerIds(project))}</span>
          </div>
        )}
      </div>

      {/* Stats */}
      <div className={clsx('grid grid-cols-1 gap-4', valueInfo && valueInfo.value !== null ? 'sm:grid-cols-4' : 'sm:grid-cols-3')}>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
          <div className="flex items-center gap-2 text-gray-500 dark:text-slate-400 text-xs mb-1">
            <Layers size={14} /> Total Tasks
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-slate-100">{project.tasks.length}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
          <div className="flex items-center gap-2 text-gray-500 dark:text-slate-400 text-xs mb-1">
            <Users size={14} /> Assigned
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-slate-100">{assignedCount} <span className="text-sm font-normal text-gray-400">/ {project.tasks.length}</span></p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
          <div className="flex items-center gap-2 text-gray-500 dark:text-slate-400 text-xs mb-1">
            <Clock size={14} /> Estimated
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-slate-100">{totalHours}h</p>
        </div>
        {valueInfo && valueInfo.value !== null && (
          <div className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
            <div className="flex items-center gap-2 text-gray-500 dark:text-slate-400 text-xs mb-1">
              <Wallet size={14} /> Project Value
            </div>
            <p className="text-2xl font-bold text-gray-900 dark:text-slate-100">
              {new Intl.NumberFormat(undefined, { style: 'currency', currency: valueInfo.currency || 'ZAR' }).format(valueInfo.value)}
            </p>
          </div>
        )}
      </div>

      {/* Task breakdown + planned pace — auto-appears only when there's data to show it from, no new toggle needed */}
      {(taskStats.completionPct !== null || timeProgress) && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 space-y-4">
          {taskStats.completionPct !== null && (
            <div>
              <div className="flex items-center justify-between text-xs text-gray-500 dark:text-slate-400 mb-2">
                <span className="font-semibold text-gray-700 dark:text-slate-300">Task Completion</span>
                <span>{taskStats.completionPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden mb-2">
                <div className="h-full bg-purple-500 rounded-full transition-all" style={{ width: `${taskStats.completionPct}%` }} />
              </div>
              <div className="grid grid-cols-4 gap-2 text-center text-[11px] text-gray-500 dark:text-slate-400">
                <div><span className="block text-sm font-bold text-gray-900 dark:text-slate-100">{taskStats.planned}</span>Planned</div>
                <div><span className="block text-sm font-bold text-gray-900 dark:text-slate-100">{taskStats.inProgress}</span>In Progress</div>
                <div><span className="block text-sm font-bold text-gray-900 dark:text-slate-100">{taskStats.completed}</span>Completed</div>
                <div><span className="block text-sm font-bold text-gray-900 dark:text-slate-100">{taskStats.remaining}</span>Remaining</div>
              </div>
            </div>
          )}
          {timeProgress && (
            <div>
              <div className="flex items-center justify-between text-xs text-gray-500 dark:text-slate-400 mb-2">
                <span className="font-semibold text-gray-700 dark:text-slate-300">Time Elapsed</span>
                <span>{timeProgress.timeProgressPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden mb-2">
                <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${timeProgress.timeProgressPct}%` }} />
              </div>
              <p className="text-[11px] text-gray-400 dark:text-slate-500">
                {timeProgress.elapsedDays} of {timeProgress.totalDays} planned days elapsed &middot; {timeProgress.remainingDays} remaining
              </p>
            </div>
          )}
          {pace !== 'unknown' && (
            <div className={clsx(
              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold',
              pace === 'behind' && 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
              pace === 'ahead' && 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
              pace === 'on-pace' && 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
            )}>
              {pace === 'behind' && <>⚠ Behind Planned Pace</>}
              {pace === 'ahead' && <>✓ Ahead of Planned Pace</>}
              {pace === 'on-pace' && <>On Pace</>}
            </div>
          )}
        </div>
      )}

      {/* Value History — only for managers/admins (same audience as edit access) */}
      {canManage && valueHistory && valueHistory.length > 0 && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setShowValueHistory(!showValueHistory)}
            className="flex items-center justify-between w-full text-left group"
          >
            <span className="text-sm font-semibold text-gray-700 dark:text-slate-300 inline-flex items-center gap-1.5">
              <Wallet size={14} className="text-gray-400 dark:text-slate-500" /> Value History
            </span>
            <ChevronDown size={16} className={clsx('text-gray-400 dark:text-slate-500 transition-transform', showValueHistory && 'rotate-180')} />
          </button>
          {showValueHistory && (
            <div className="mt-3 space-y-2">
              {valueHistory.map((h) => {
                const fmt = (v: number | null, c: string | null) => v === null ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency: c || 'ZAR' }).format(v);
                return (
                  <div key={h.id} className="text-xs text-gray-500 dark:text-slate-400 flex flex-wrap items-baseline gap-x-1.5">
                    <span className="font-medium text-gray-700 dark:text-slate-300">{h.actor_name}</span>
                    <span>changed Project Value</span>
                    <span className="font-mono">{fmt(h.old_value, h.old_currency)} → {fmt(h.new_value, h.new_currency)}</span>
                    <span className="text-gray-400 dark:text-slate-500">· {new Date(h.created_at).toLocaleString()}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Project References */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700">
        <ReferencesSection
          attachments={project.attachments || []}
          onAttachmentsChange={(next) => updateProject(project.id, { attachments: next })}
          links={project.links || []}
          onLinksChange={(next) => updateProject(project.id, { links: next })}
          title="Project References"
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          emptyHint="Discovery meetings, requirements, proposals, scope docs, wireframes, Figma/GitHub links, screenshots, and more — managed here without leaving the project"
        />
      </div>

      {/* Task list */}
      <div>
        <div className="flex items-center justify-between mb-4 gap-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">Project Tasks</h2>
          <div className="flex items-center gap-2">
            {canManage && project.tasks.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAssignAll(true)}
                className={clsx(
                  'px-3 py-2 sm:py-1.5 rounded-lg text-sm sm:text-xs font-medium cursor-pointer',
                  'bg-emerald-100 text-emerald-700 hover:bg-emerald-200',
                  'dark:bg-emerald-900/30 dark:text-emerald-300 dark:hover:bg-emerald-900/50',
                  'transition-colors'
                )}
                title="Assign every task in this project to one or more people"
              >
                Assign all to…
              </button>
            )}
            <button
              onClick={() => setShowAddTask(true)}
              className={clsx(
                'px-4 py-2 sm:px-3 sm:py-1.5 rounded-lg text-sm sm:text-xs font-medium flex items-center gap-1.5',
                'bg-purple-100 text-purple-700 hover:bg-purple-200',
                'dark:bg-purple-900/30 dark:text-purple-300 dark:hover:bg-purple-900/50',
                'transition-colors'
              )}
            >
              <Plus size={14} /> Add Task
            </button>
          </div>
        </div>

        {/* Template tabs (5) — only when the project has multiple templates */}
        {(templateIds.length > 1 || sortedTasks.some((t) => t.templateId)) && (
          <div className="flex flex-wrap gap-2 mb-4">
            <button
              onClick={() => setActiveTemplateTab('all')}
              className={clsx(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
                effectiveTab === 'all'
                  ? 'bg-purple-600 border-purple-600 text-white shadow-sm dark:bg-purple-500 dark:border-purple-500'
                  : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-600'
              )}
            >
              <Layers size={12} />
              All
              <span className={clsx('text-[10px] font-semibold', effectiveTab === 'all' ? 'text-purple-100' : 'text-purple-600 dark:text-purple-400')}>
                {sortedTasks.length}
              </span>
            </button>
            {templateIds.map((tid) => {
              const tmpl = projectTemplates.find((t) => t.id === tid);
              const count = countByTemplate(tid);
              const isActive = effectiveTab === tid;
              return (
                <button
                  key={tid}
                  onClick={() => setActiveTemplateTab(tid)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
                    isActive
                      ? 'bg-purple-600 border-purple-600 text-white shadow-sm dark:bg-purple-500 dark:border-purple-500'
                      : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-600'
                  )}
                >
                  <span>{getTemplateIcon(tid, 12)}</span>
                  {tmpl?.name || tid}
                  <span className={clsx('text-[10px] font-semibold', isActive ? 'text-purple-100' : 'text-purple-600 dark:text-purple-400')}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {showAddTask && (
          <div className="mb-3 relative">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  ref={addTaskInputRef}
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => { setNewTaskTitle(e.target.value); setShowSuggestions(true); }}
                  onFocus={() => setShowSuggestions(true)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat) handleAddTaskToProject(); if (e.key === 'Escape') { setShowAddTask(false); setShowSuggestions(false); setNewTaskDescription(''); } }}
                  placeholder="Type to search suggested tasks..."
                  className={clsx(
                    'w-full rounded-lg px-4 py-2.5 text-sm',
                    'bg-white border border-gray-300 text-gray-800 placeholder-gray-400',
                    'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                    'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                  )}
                  autoFocus
                />

                {/* Suggestions dropdown */}
                {showSuggestions && filteredSuggestions.length > 0 && (
                  <div
                    ref={suggestionRef}
                    className={clsx(
                      'absolute top-full left-0 right-0 mt-1 z-50',
                      'bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700',
                      'rounded-xl shadow-xl max-h-72 overflow-y-auto'
                    )}
                  >
                    {/* Header */}
                    <div className="px-3 py-2 border-b border-gray-100 dark:border-slate-700 flex items-center justify-between">
                      <p className="text-[10px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wider flex items-center gap-1">
                        <Sparkles size={10} className="text-purple-500" /> Suggested Tasks
                      </p>
                      <span className="text-[10px] text-gray-400 dark:text-slate-500">
                        {filteredSuggestions.length} available
                      </span>
                    </div>

                    {/* Template suggestions */}
                    {filteredSuggestions.filter((s) => s.source === 'template').length > 0 && (
                      <>
                        <div className="px-3 py-1.5 bg-purple-50/50 dark:bg-purple-900/10 sticky top-0">
                          <span className="text-[10px] font-bold text-purple-600 dark:text-purple-400 flex items-center gap-1">
                            <Layers size={10} /> From {template?.name || 'Template'}
                          </span>
                        </div>
                        {filteredSuggestions.filter((s) => s.source === 'template').map((s, i) => (
                          <button
                            key={`t-${i}`}
                            type="button"
                            onClick={() => handleSelectSuggestion(s)}
                            className="w-full text-left px-3 py-2.5 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors border-b border-gray-50 dark:border-slate-700/50 last:border-0"
                          >
                            <div className="flex items-center gap-2">
                              <span className={clsx('w-1.5 h-1.5 rounded-full flex-shrink-0', priorityConfig[s.priority].dot)} />
                              <span className="text-sm font-medium text-gray-800 dark:text-slate-200">{s.title}</span>
                              <span className={clsx('text-[9px] font-medium ml-auto flex-shrink-0', priorityConfig[s.priority].color)}>
                                {priorityConfig[s.priority].label}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5 ml-3.5 line-clamp-1">{s.description}</p>
                            <div className="flex items-center gap-2 mt-1 ml-3.5">
                              <span className="text-[9px] text-gray-400 dark:text-slate-500 flex items-center gap-0.5">
                                <Clock size={8} /> {s.estimatedHours}h
                              </span>
                              {s.tags.slice(0, 3).map((tag) => (
                                <span key={tag} className="text-[8px] px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </button>
                        ))}
                      </>
                    )}

                    {/* Industry / extra suggestions */}
                    {filteredSuggestions.filter((s) => s.source === 'industry').length > 0 && (
                      <>
                        <div className="px-3 py-1.5 bg-blue-50/50 dark:bg-blue-900/10 sticky top-0">
                          <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                            <Sparkles size={10} /> More Suggestions
                          </span>
                        </div>
                        {filteredSuggestions.filter((s) => s.source === 'industry').map((s, i) => (
                          <button
                            key={`e-${i}`}
                            type="button"
                            onClick={() => handleSelectSuggestion(s)}
                            className="w-full text-left px-3 py-2.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors border-b border-gray-50 dark:border-slate-700/50 last:border-0"
                          >
                            <div className="flex items-center gap-2">
                              <span className={clsx('w-1.5 h-1.5 rounded-full flex-shrink-0', priorityConfig[s.priority].dot)} />
                              <span className="text-sm font-medium text-gray-800 dark:text-slate-200">{s.title}</span>
                              <span className={clsx('text-[9px] font-medium ml-auto flex-shrink-0', priorityConfig[s.priority].color)}>
                                {priorityConfig[s.priority].label}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5 ml-3.5 line-clamp-1">{s.description}</p>
                            <div className="flex items-center gap-2 mt-1 ml-3.5">
                              <span className="text-[9px] text-gray-400 dark:text-slate-500 flex items-center gap-0.5">
                                <Clock size={8} /> {s.estimatedHours}h
                              </span>
                              {s.tags.slice(0, 3).map((tag) => (
                                <span key={tag} className="text-[8px] px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
              <button onClick={handleAddTaskToProject} disabled={!newTaskTitle.trim()} className="px-4 py-2.5 rounded-lg bg-purple-600 text-white text-sm font-medium hover:bg-purple-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex-shrink-0">Add</button>
              <button onClick={() => { setShowAddTask(false); setShowSuggestions(false); setNewTaskDescription(''); }} className="px-4 py-2.5 rounded-lg bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-300 text-sm font-medium hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors flex-shrink-0">Cancel</button>
            </div>
            {/* Description field — shown once user has typed a title */}
            {newTaskTitle.trim() && (
              <div className="mt-2">
                <textarea
                  value={newTaskDescription}
                  onChange={(e) => setNewTaskDescription(e.target.value)}
                  rows={2}
                  placeholder="Task description (optional)…"
                  className={clsx(
                    'w-full rounded-lg px-4 py-2.5 text-sm resize-none',
                    'bg-white border border-gray-200 text-gray-800 placeholder-gray-400',
                    'dark:bg-slate-700/50 dark:border-slate-600 dark:text-slate-100 dark:placeholder-slate-500',
                    'focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20'
                  )}
                />
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          {effectiveTasks.length === 0 ? (
            <div className="py-12 text-center">
              <AlertCircle size={32} className="mx-auto text-gray-300 dark:text-slate-600 mb-2" />
              <p className="text-sm text-gray-400 dark:text-slate-500">No tasks yet. Add tasks to get started.</p>
            </div>
          ) : (
            <>
            {effectiveTasks.map((task) => {
              const assigneeIds = getAssigneeIds(task);
              const assignees = assigneeIds.map((id) => assignableMembers.find((p) => p.id === id)).filter((m): m is (typeof assignableMembers)[number] => !!m);
              const assignee = assignees[0] ?? null;
              const pc = priorityConfig[task.priority];
              const isEditingThis = editingTaskId === task.id;
              return (
                <div key={task.id} className={clsx('flex flex-col gap-3 p-4 rounded-xl bg-white dark:bg-slate-800/50 border transition-shadow', isEditingThis ? 'border-purple-400 dark:border-purple-500 shadow-md' : 'border-gray-200 dark:border-slate-700 hover:shadow-sm sm:flex-row sm:items-center')}>
                  {isEditingThis ? (
                    /* ── Inline edit form ── */
                    <div className="flex-1 space-y-2">
                      <input
                        autoFocus
                        value={editingTaskValues.title}
                        onChange={(e) => setEditingTaskValues((v) => ({ ...v, title: e.target.value }))}
                        placeholder="Task title"
                        className="w-full px-3 py-2 rounded-lg text-sm font-semibold bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400"
                      />
                      <textarea
                        value={editingTaskValues.description}
                        onChange={(e) => setEditingTaskValues((v) => ({ ...v, description: e.target.value }))}
                        placeholder="Description (optional)"
                        rows={2}
                        className="w-full px-3 py-2 rounded-lg text-xs resize-none bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-slate-300 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400"
                      />
                      <div className="flex items-center gap-2 flex-wrap">
                        <select
                          value={editingTaskValues.priority}
                          onChange={(e) => setEditingTaskValues((v) => ({ ...v, priority: e.target.value }))}
                          className="px-2 py-1.5 rounded-lg text-xs bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="urgent">Urgent</option>
                        </select>
                        <div className="flex items-center gap-1">
                          <Clock size={11} className="text-gray-400" />
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={editingTaskValues.estimatedHours}
                            onChange={(e) => setEditingTaskValues((v) => ({ ...v, estimatedHours: parseFloat(e.target.value) || 0 }))}
                            className="w-16 px-2 py-1.5 rounded-lg text-xs bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                          />
                          <span className="text-xs text-gray-400">h</span>
                        </div>
                        <input
                          value={editingTaskValues.tags}
                          onChange={(e) => setEditingTaskValues((v) => ({ ...v, tags: e.target.value }))}
                          placeholder="Tags (comma-separated)"
                          className="flex-1 min-w-28 px-2 py-1.5 rounded-lg text-xs bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-slate-300 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                        />
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          onClick={() => setEditingTaskId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-600 transition-colors"
                        >Cancel</button>
                        <button
                          onClick={() => {
                            if (!editingTaskValues.title.trim()) return;
                            updateProjectTask(project.id, task.id, {
                              title: editingTaskValues.title.trim(),
                              description: editingTaskValues.description.trim(),
                              priority: editingTaskValues.priority as ProjectTask['priority'],
                              estimatedHours: editingTaskValues.estimatedHours,
                              tags: editingTaskValues.tags.split(',').map((t) => t.trim()).filter(Boolean),
                            });
                            setEditingTaskId(null);
                          }}
                          disabled={!editingTaskValues.title.trim()}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >Save</button>
                      </div>
                    </div>
                  ) : (
                  /* ── Read view ── */
                  <>
                  {/* Task info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <h4 className="text-sm font-semibold text-gray-900 dark:text-slate-100">{task.title}</h4>
                      <span className={clsx('flex items-center gap-1 text-[10px] font-medium flex-shrink-0', pc.color)}>
                        <span className={clsx('w-1.5 h-1.5 rounded-full', pc.dot)} />
                        {pc.label}
                      </span>
                      {task.templateId && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-600 dark:bg-purple-900/20 dark:text-purple-300">
                          {projectTemplates.find((t) => t.id === task.templateId)?.name || task.templateId}
                        </span>
                      )}
                    </div>
                    {task.description && (
                      <p className="text-xs text-gray-500 dark:text-slate-400 line-clamp-2 sm:truncate">{task.description}</p>
                    )}
                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      <span className="text-[10px] text-gray-400 dark:text-slate-500 flex items-center gap-1">
                        <Clock size={10} /> {task.estimatedHours}h
                      </span>
                      {task.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="text-[9px] px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400">
                          {tag}
                        </span>
                      ))}
                    </div>

                    {/* 2) Task progress visibility — live from the linked board task.
                        The same `progress` value drives 'In Progress' status in taskStore. */}
                    {(() => {
                      const titleKey = task.title.trim().toLowerCase();
                      const linked = task.linkedTaskId
                        ? boardTasks.find((bt) => bt.id === task.linkedTaskId)
                        : boardTasks.find((bt) => bt.projectId === project.id && (bt.title || '').trim().toLowerCase() === titleKey);
                      const isDone = linked?.status === 'completed' || linked?.status === 'review';
                      const pct = isDone ? 100 : linked ? Math.round(linked.progress ?? 0) : 0;
                      const label = !linked ? 'Not started' : isDone ? 'Completed' : `${pct}%`;
                      // Collaborators from BOTH sources (board-task invites + migrated
                      // project-task collaborators), deduped by user.
                      const seen = new Set<string>();
                      const acceptedCollabs: { userId: string; name: string; myProgress?: number }[] = [];
                      for (const col of (linked?.collaborators || []).filter((x) => x.status === 'accepted')) {
                        if (seen.has(col.userId)) continue;
                        seen.add(col.userId);
                        acceptedCollabs.push(col);
                      }
                      for (const col of (task.projectTaskCollaborators || []).filter((x) => x.status === 'accepted')) {
                        if (seen.has(col.userId)) continue;
                        seen.add(col.userId);
                        acceptedCollabs.push(col);
                      }
                      return (
                        <div className="mt-2 space-y-1">
                          <div className="flex items-center gap-2 max-w-56">
                            <div className="flex-1 h-1.5 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden">
                              <div className="h-full bg-purple-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                            </div>
                            <span className={clsx(
                              'text-[10px] font-semibold flex-shrink-0',
                              !linked ? 'text-gray-400 dark:text-slate-500' : isDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-purple-600 dark:text-purple-400'
                            )}>
                              Owner {label}
                            </span>
                          </div>
                          {acceptedCollabs.map((col) => (
                            <div key={col.userId} className="flex items-center gap-2 max-w-56">
                              <div className="flex-1 h-1.5 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden">
                                <div className="h-full bg-teal-500 rounded-full transition-all" style={{ width: `${col.myProgress ?? 0}%` }} />
                              </div>
                              <span className="text-[10px] font-semibold flex-shrink-0 text-teal-600 dark:text-teal-400">
                                {col.name.split(' ')[0]} {col.myProgress ?? 0}%
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Assignee + actions — full width on mobile */}
                  <div className="flex items-center gap-2 flex-shrink-0 border-t sm:border-t-0 border-gray-100 dark:border-slate-700/50 pt-3 sm:pt-0">
                    {assignee ? (
                      <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
                        <button
                          onClick={() => openDmChat(assignee!.id)}
                          className="flex items-center gap-2 hover:bg-purple-50 dark:hover:bg-purple-900/20 rounded-lg px-2 py-1 transition-colors cursor-pointer"
                          title={`Chat with ${assignee!.name}`}
                        >
                          <img src={assignee!.avatar} alt={assignee!.name} className="w-7 h-7 rounded-full ring-2 ring-transparent hover:ring-purple-400 transition-all object-cover" />
                          <span className="text-xs text-gray-600 dark:text-slate-300">{assignee!.name.split(' ')[0]}</span>
                        </button>
                        {canManage && (
                          <select
                            value={task.assignedTo || ''}
                            onChange={(e) => {
                              if (e.target.value && e.target.value !== task.assignedTo) {
                                assignProjectTask(project.id, task.id, e.target.value);
                              }
                            }}
                            className={clsx(
                              'rounded-lg px-1.5 py-1 text-[10px] font-medium appearance-none cursor-pointer',
                              'bg-gray-100 border border-gray-200 text-gray-500',
                              'dark:bg-slate-700 dark:border-slate-600 dark:text-slate-400',
                              'hover:border-purple-400 dark:hover:border-purple-500',
                              'focus:outline-none focus:ring-2 focus:ring-purple-500/30'
                            )}
                            title="Reassign owner (replaces)"
                            style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M16 3h5v5'/%3E%3Cpath d='M8 21H3v-5'/%3E%3Cpath d='M21 3l-7 7'/%3E%3Cpath d='M3 21l7-7'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'center', backgroundSize: '12px', width: '28px', height: '28px', color: 'transparent' }}
                          >
                            <option value="" style={{ color: 'inherit' }}>Assign…</option>
                            {assignableMembers.map((p) => (
                              <option key={p.id} value={p.id} style={{ color: 'inherit' }}>{p.name}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    ) : canManage ? (
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) assignProjectTask(project.id, task.id, e.target.value);
                        }}
                        className={clsx(
                          'rounded-lg px-3 py-2 sm:py-1 text-sm sm:text-xs flex-1 sm:flex-initial',
                          'bg-white border border-dashed border-gray-300 text-gray-400',
                          'dark:bg-slate-700 dark:border-slate-600 dark:text-slate-400',
                          'focus:outline-none focus:border-purple-500'
                        )}
                      >
                        <option value="">Assign owner…</option>
                        {assignableMembers.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs text-gray-400 dark:text-slate-500 italic">Unassigned</span>
                    )}

                    {(() => {
                      const isAssignedToMe = isTaskAssignedTo(task, currentUserId);
                      const isOnBoard = !!task.linkedTaskId;
                      const isSelected = isAssignedToMe || isOnBoard;
                      if (isSelected) {
                        return (
                          <span
                            title={isOnBoard ? 'On your Tasks board' : 'Assigned to you'}
                            className="p-2 sm:p-1.5 rounded-lg text-emerald-500 dark:text-emerald-400"
                          >
                            <CheckCircle2 size={18} className="sm:w-4 sm:h-4 fill-emerald-500 dark:fill-emerald-400 text-white dark:text-slate-900" />
                          </span>
                        );
                      }
                      return (
                        <button
                          onClick={() => {
                            // Become the sole owner (single-owner rule) and add to board.
                            if (currentUserId) assignProjectTask(project.id, task.id, currentUserId);
                            handleCreateActualTask(task);
                          }}
                          title="Assign to me & add to Tasks board"
                          className="p-2 sm:p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/30 text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                        >
                          <CheckCircle2 size={18} className="sm:w-4 sm:h-4" />
                        </button>
                      );
                    })()}

                    {canManage && (
                      <button
                        onClick={() => {
                          setEditingTaskId(task.id);
                          setEditingTaskValues({
                            title: task.title,
                            description: task.description,
                            priority: task.priority,
                            estimatedHours: task.estimatedHours,
                            tags: task.tags.join(', '),
                          });
                        }}
                        className="p-2 sm:p-1.5 rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/30 text-gray-400 hover:text-purple-600 dark:hover:text-purple-400 transition-colors"
                        title="Edit task"
                      >
                        <Pencil size={16} className="sm:w-3.5 sm:h-3.5" />
                      </button>
                    )}
                    {canManage && (
                      <button
                        onClick={() => setRemoveTaskConfirm({ id: task.id, title: task.title })}
                        className="p-2 sm:p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 text-gray-400 hover:text-red-500 dark:hover:text-red-400 transition-colors"
                        title="Remove task"
                      >
                        <Trash2 size={16} className="sm:w-3.5 sm:h-3.5" />
                      </button>
                    )}
                  </div>
                  </>
                  )}
                </div>
              );
            })}
            {/* Quick-add row at the bottom of the list */}
            <button
              onClick={() => { setShowAddTask(true); setTimeout(() => addTaskInputRef.current?.focus(), 50); }}
              className={clsx(
                'w-full flex items-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed',
                'border-gray-200 dark:border-slate-700 text-gray-400 dark:text-slate-500',
                'hover:border-purple-400 hover:text-purple-500 dark:hover:border-purple-500 dark:hover:text-purple-400',
                'transition-colors text-sm font-medium'
              )}
            >
              <Plus size={15} />
              Add a task
            </button>
            </>
          )}
        </div>
      </div>

      {/* Assign-all (multi) modal */}
      {showAssignAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowAssignAll(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-6 w-full max-w-md z-10" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center flex-shrink-0">
                <Users size={18} className="text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">Assign all tasks to</h3>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
                  Every task gets one owner. Pick who.
                </p>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1.5 mb-4">
              {assignableMembers.map((m) => {
                const isOn = assignAllId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAssignAllId(m.id)}
                    className={clsx(
                      'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-all',
                      isOn
                        ? 'border-emerald-400 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-900/20'
                        : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800/50',
                    )}
                  >
                    <span className={clsx(
                      'w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all',
                      isOn
                        ? 'bg-emerald-500 border-emerald-500 text-white dark:bg-emerald-400 dark:border-emerald-400 dark:text-slate-900'
                        : 'border-gray-300 dark:border-slate-600',
                    )}>
                      {isOn && <Check size={11} />}
                    </span>
                    {m.avatar ? (
                      <img src={m.avatar} alt={m.name} className="w-7 h-7 rounded-full object-cover flex-shrink-0" />
                    ) : (
                      <span className="w-7 h-7 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center flex-shrink-0 text-xs font-bold text-purple-600 dark:text-purple-400">
                        {m.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-gray-800 dark:text-slate-200 truncate">{m.name}</span>
                      {m.title && <span className="block text-[11px] text-gray-400 dark:text-slate-500 truncate">{m.title}</span>}
                    </span>
                  </button>
                );
              })}
              {assignableMembers.length === 0 && (
                <p className="text-sm text-gray-400 dark:text-slate-500 text-center py-6">No team members available</p>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setShowAssignAll(false)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                disabled={!assignAllId}
                onClick={() => {
                  const count = assignAllProjectTasks(project.id, assignAllId);
                  const name = assignableMembers.find((m) => m.id === assignAllId)?.name || '';
                  setShowAssignAll(false);
                  setAssignAllId('');
                  if (count > 0) {
                    addToast({
                      type: 'success',
                      title: 'All tasks assigned',
                      message: `${count} task${count > 1 ? 's' : ''} now owned by ${name}`,
                      duration: 4000,
                    });
                  } else {
                    addToast({
                      type: 'info',
                      title: 'Already assigned',
                      message: `Every task is already owned by ${name}`,
                      duration: 3500,
                    });
                  }
                }}
                className={clsx(
                  'flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed',
                  'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600',
                )}
              >
                Assign owner
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove project task confirm modal */}
      {removeTaskConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setRemoveTaskConfirm(null)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-8 w-full max-w-md z-10 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center mx-auto mb-5">
              <Trash2 size={28} className="text-red-500 dark:text-red-400" />
            </div>
            <h3 className="text-xl font-bold text-gray-900 dark:text-slate-100 mb-2">Remove Task?</h3>
            <p className="text-sm text-gray-500 dark:text-slate-400 mb-6">
              Are you sure you want to remove "<strong className="text-gray-700 dark:text-slate-200">{removeTaskConfirm.title}</strong>"? This action cannot be undone.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={() => setRemoveTaskConfirm(null)}
                className="px-6 py-2.5 rounded-lg text-sm font-medium bg-transparent hover:bg-gray-100 text-gray-600 border border-gray-300 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  removeProjectTask(project.id, removeTaskConfirm.id);
                  addToast({ type: 'success', title: 'Task removed', message: `"${removeTaskConfirm.title}" has been removed from this project.`, duration: 4000 });
                  setRemoveTaskConfirm(null);
                }}
                className="px-6 py-2.5 rounded-lg text-sm font-medium bg-red-500 hover:bg-red-600 text-white transition-colors"
              >
                Remove Task
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 6) Support & Maintenance handover modal */}
      {showSupportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowSupportModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-6 w-full max-w-md z-10" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-teal-100 dark:bg-teal-900/30 flex items-center justify-center flex-shrink-0">
                <HeartHandshake size={18} className="text-teal-600 dark:text-teal-400" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">Project end date</h3>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
                  {project.status === 'completed' ? 'Update the end dates for this project.' : 'When will this project end? These dates count down on its card.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
                  Support until
                </label>
                <input
                  type="date"
                  value={completionSupportUntil}
                  onChange={(e) => setCompletionSupportUntil(e.target.value)}
                  className={clsx(
                    'w-full px-3 py-2.5 rounded-xl text-sm border',
                    'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                    'border-gray-200 dark:border-slate-600',
                    'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
                  )}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
                  Hosting until
                </label>
                <input
                  type="date"
                  value={completionHostingUntil}
                  onChange={(e) => setCompletionHostingUntil(e.target.value)}
                  className={clsx(
                    'w-full px-3 py-2.5 rounded-xl text-sm border',
                    'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                    'border-gray-200 dark:border-slate-600',
                    'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
                  )}
                />
              </div>
            </div>

            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
              Support & Maintenance Owner — pick one
            </label>
            <div className="max-h-56 overflow-y-auto space-y-1.5 mb-3">
              {assignableMembers.map((m) => {
                const isOn = supportOwnerIds[0] === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => { setSupportOwnerIds([m.id]); setSupportSkip(false); }}
                    className={clsx(
                      'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-all',
                      isOn
                        ? 'border-teal-400 bg-teal-50 dark:border-teal-600 dark:bg-teal-900/20'
                        : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800/50',
                    )}
                  >
                    <span className={clsx(
                      'w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all',
                      isOn
                        ? 'bg-teal-500 border-teal-500 text-white dark:bg-teal-400 dark:border-teal-400 dark:text-slate-900'
                        : 'border-gray-300 dark:border-slate-600',
                    )}>
                      {isOn && <Check size={11} />}
                    </span>
                    {m.avatar ? (
                      <img src={m.avatar} alt={m.name} className="w-7 h-7 rounded-full object-cover flex-shrink-0" />
                    ) : (
                      <span className="w-7 h-7 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center flex-shrink-0 text-xs font-bold text-purple-600 dark:text-purple-400">
                        {m.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-gray-800 dark:text-slate-200 truncate">{m.name}</span>
                      {m.title && <span className="block text-[11px] text-gray-400 dark:text-slate-500 truncate">{m.title}</span>}
                    </span>
                  </button>
                );
              })}
              {assignableMembers.length === 0 && (
                <p className="text-sm text-gray-400 dark:text-slate-500 text-center py-6">No team members available</p>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-slate-300 mb-5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={supportSkip}
                onChange={(e) => { setSupportSkip(e.target.checked); if (e.target.checked) setSupportOwnerIds([]); }}
                className="rounded border-gray-300 dark:border-slate-600 text-purple-600 focus:ring-purple-500/30"
              />
              Skip for now (I’ll assign later)
            </label>

            <div className="flex gap-3">
              <button
                onClick={() => setShowSupportModal(false)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={project.status === 'completed' ? handleSaveSupportOwner : handleCompleteWithHandover}
                disabled={supportOwnerIds.length === 0 && !supportSkip}
                className={clsx(
                  'flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed',
                  'bg-gradient-to-r from-purple-600 to-blue-600 text-white',
                  'hover:from-purple-700 hover:to-blue-700'
                )}
              >
                {project.status === 'completed' ? 'Save Dates & Owner' : 'Mark Completed'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ── Edit Project Modal ─────────────────────────────────────────────────
const PROJECT_STATUSES = [
  { value: 'planning', label: 'Planning' },
  { value: 'active',   label: 'Active' },
  { value: 'on-hold',  label: 'On Hold' },
  { value: 'completed',label: 'Completed' },
] as const;

interface EditProjectModalProps {
  project: {
    id: string; name: string; description?: string; status: string; icon: string; templateId: string;
    attachments?: Attachment[]; links?: TaskLink[];
    valueVisibility?: Project['valueVisibility']; valueVisibleUserIds?: string[]; cardDisplay?: Project['cardDisplay'];
    projectType?: Project['projectType']; projectLeadId?: string; plannedStartDate?: Date; plannedCompletionDate?: Date;
    supportUntil?: Date; hostingUntil?: Date;
    supportOwnerId?: string; supportOwnerIds?: string[];
  };
  onClose: () => void;
  onSave: (id: string, updates: {
    name: string; description: string; status: string; icon: string; attachments?: Attachment[]; links?: TaskLink[];
    value?: number; currency?: string; valueVisibility?: Project['valueVisibility']; valueVisibleUserIds?: string[]; cardDisplay?: Project['cardDisplay'];
    projectType?: Project['projectType']; projectLeadId?: string; plannedStartDate?: Date; plannedCompletionDate?: Date;
    supportUntil?: Date; hostingUntil?: Date;
    supportOwnerId?: string; supportOwnerIds?: string[];
  }) => void;
}
const EditProjectModal: React.FC<EditProjectModalProps> = ({ project, onClose, onSave }) => {
  const user = useUserStore((s) => s.user);
  const assignableMembers = useUserStore((s) => s.assignableMembers);
  const keepMockData = useSettingsStore((s) => s.keepMockData);
  const { items: mediaItems, add: addToMediaLibrary } = useMediaLibrary();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description || '');
  const [status, setStatus] = useState(project.status);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(
    project.icon && project.icon.startsWith('data:image') ? project.icon : null
  );
  const [logoError, setLogoError] = useState('');
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [refAttachments, setRefAttachments] = useState<Attachment[]>(project.attachments || []);
  const [refLinks, setRefLinks] = useState<TaskLink[]>(project.links || []);
  const [valueAmount, setValueAmount] = useState('');
  const [valueCurrency, setValueCurrency] = useState('ZAR');
  const [valueVisibility, setValueVisibility] = useState<NonNullable<Project['valueVisibility']>>(project.valueVisibility || 'admins');
  const [valueVisibleUserIds, setValueVisibleUserIds] = useState<string[]>(project.valueVisibleUserIds || []);
  const [cardDisplay, setCardDisplay] = useState<NonNullable<Project['cardDisplay']>>({ ...DEFAULT_CARD_DISPLAY, ...(project.cardDisplay || {}) });
  const [showValueSection, setShowValueSection] = useState(false);
  const [projectType, setProjectType] = useState<NonNullable<Project['projectType']>>(project.projectType || 'external');
  const [projectLeadId, setProjectLeadId] = useState(project.projectLeadId || '');
  const [plannedStart, setPlannedStart] = useState(toDateInputValue(project.plannedStartDate));
  const [plannedCompletion, setPlannedCompletion] = useState(toDateInputValue(project.plannedCompletionDate));
  const [supportUntil, setSupportUntil] = useState(toDateInputValue(project.supportUntil));
  const [hostingUntil, setHostingUntil] = useState(toDateInputValue(project.hostingUntil));
  const [supportOwnerIds, setSupportOwnerIds] = useState<string[]>(getSupportOwnerIds(project));

  // Prefill the current value/currency via the authorized RPC — never
  // trust/derive this from the bulk project object, since it's
  // deliberately never populated there. If the viewer isn't authorized to
  // see it, getValue returns nulls and the field just stays blank (they
  // simply can't prefill what they can't see — consistent with the
  // enforcement model, not a bug).
  useEffect(() => {
    let cancelled = false;
    projectDb.getValue(project.id, keepMockData).then((res) => {
      if (cancelled || !res) return;
      if (res.value !== null) setValueAmount(String(res.value));
      if (res.currency) setValueCurrency(res.currency);
    });
    return () => { cancelled = true; };
  }, [project.id, keepMockData]);

  const MAX_LOGO_BYTES = 1024 * 1024; // 1MB — keeps the DB row small since it's stored as a data URL
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError('');
    if (!file.type.startsWith('image/')) {
      setLogoError('Please choose an image file.');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo must be under 1MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setLogoDataUrl(result);
      // Save to the central media library so it can be re-picked later
      addToMediaLibrary(result, { name: file.name, size: file.size, type: file.type });
    };
    reader.readAsDataURL(file);
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const fallbackIcon = projectTemplates.find((t) => t.id === project.templateId)?.icon || '🔧';
    onSave(project.id, {
      name: name.trim(),
      description: description.trim(),
      status,
      icon: logoDataUrl || fallbackIcon,
      attachments: refAttachments,
      links: refLinks,
      value: valueAmount.trim() !== '' ? Number(valueAmount) : undefined,
      currency: valueAmount.trim() !== '' ? valueCurrency : undefined,
      valueVisibility,
      valueVisibleUserIds: valueVisibility === 'selected' && valueVisibleUserIds.length > 0 ? valueVisibleUserIds : undefined,
      cardDisplay,
      projectType,
      // '' means "no lead" — keep it as '' so clearing the lead actually
      // reaches the DB (undefined would be dropped by the update whitelist).
      projectLeadId,
      plannedStartDate: plannedStart ? new Date(plannedStart) : undefined,
      plannedCompletionDate: plannedCompletion ? new Date(plannedCompletion) : undefined,
      supportUntil: supportUntil ? new Date(supportUntil) : undefined,
      hostingUntil: hostingUntil ? new Date(hostingUntil) : undefined,
      supportOwnerId: supportOwnerIds[0],
      supportOwnerIds,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className={clsx(
        // Scroll when the expanded Planning section makes the form taller
        // than the viewport (same pattern as the Create wizard panel) —
        // otherwise Save/lead select are unreachable on short screens.
        'relative w-full max-w-md rounded-2xl shadow-2xl p-6 z-10 max-h-[100dvh] sm:max-h-[90vh] overflow-y-auto',
        'bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700'
      )}>
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">Edit Project</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">Project Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className={clsx(
                'w-full px-3 py-2.5 rounded-xl text-sm border',
                'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                'border-gray-200 dark:border-slate-600 placeholder-gray-400 dark:placeholder-slate-500',
                'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
              )}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className={clsx(
                'w-full px-3 py-2.5 rounded-xl text-sm border resize-none',
                'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                'border-gray-200 dark:border-slate-600 placeholder-gray-400 dark:placeholder-slate-500',
                'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
              )}
              placeholder="What is this project about?"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">Project Type</label>
            <select
              value={projectType}
              onChange={(e) => setProjectType(e.target.value as NonNullable<Project['projectType']>)}
              className={clsx(
                'w-full px-3 py-2.5 rounded-xl text-sm border',
                'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                'border-gray-200 dark:border-slate-600',
                'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400 cursor-pointer'
              )}
            >
              {PROJECT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
              Company Logo <span className="text-gray-400 dark:text-slate-500 font-normal">(optional)</span>
            </label>
            <div className="flex items-center gap-3">
              <div
                onClick={() => logoInputRef.current?.click()}
                className={clsx(
                  'w-14 h-14 rounded-xl flex items-center justify-center cursor-pointer overflow-hidden flex-shrink-0 border-2 border-dashed transition-colors',
                  logoDataUrl
                    ? 'border-transparent'
                    : 'border-gray-200 dark:border-slate-700 hover:border-purple-300 dark:hover:border-purple-700/50 bg-gray-50 dark:bg-slate-800/50'
                )}
              >
                {logoDataUrl ? (
                  <img src={logoDataUrl} alt="Logo preview" className="w-full h-full object-cover" />
                ) : (
                  <Building2 size={20} className="text-gray-300 dark:text-slate-600" />
                )}
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-slate-700/50 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
                  >
                    <ImageIcon size={12} />
                    {logoDataUrl ? 'Change logo' : 'Upload logo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImagePicker(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-50 text-purple-600 hover:bg-purple-100 dark:bg-purple-900/20 dark:text-purple-300 dark:hover:bg-purple-900/40 transition-colors"
                  >
                    <ImageIcon size={12} />
                    Choose from library ({mediaItems.length})
                  </button>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl(null)}
                      className="text-xs text-gray-400 hover:text-red-500 dark:text-slate-500 dark:hover:text-red-400 transition-colors"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-1">
                  Shown as a circular badge on this project's cards. Uploaded images are saved to the media library automatically. PNG/JPG, up to 1MB.
                </p>
                {logoError && <p className="text-[11px] text-red-500 mt-1">{logoError}</p>}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="sr-only"
              />
            </div>
          </div>
          <ImagePickerModal isOpen={showImagePicker} onClose={() => setShowImagePicker(false)} onPick={setLogoDataUrl} />
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
              Project References <span className="text-gray-400 dark:text-slate-500 font-normal">(optional)</span>
            </label>
            <div className="p-3 rounded-xl bg-gray-50/50 dark:bg-slate-800/20 border border-gray-200 dark:border-slate-700/50">
              <ReferencesSection
                attachments={refAttachments}
                onAttachmentsChange={setRefAttachments}
                links={refLinks}
                onLinksChange={setRefLinks}
                enablePaste={false}
                currentUserId={user?.id}
                currentUserName={user?.name}
                title="Files & Links"
                emptyHint="Upload docs, screenshots, or link Discovery Meetings, Figma, GitHub, and more"
              />
            </div>
          </div>
          <ProjectValueSection
            amount={valueAmount}
            onAmountChange={setValueAmount}
            currency={valueCurrency}
            onCurrencyChange={setValueCurrency}
            visibility={valueVisibility}
            onVisibilityChange={setValueVisibility}
            visibleUserIds={valueVisibleUserIds}
            onVisibleUserIdsChange={setValueVisibleUserIds}
            cardDisplay={cardDisplay}
            onCardDisplayChange={setCardDisplay}
            assignableMembers={assignableMembers}
            expanded={showValueSection}
            onToggleExpanded={() => setShowValueSection(!showValueSection)}
            plannedStart={plannedStart}
            onPlannedStartChange={setPlannedStart}
            plannedCompletion={plannedCompletion}
            onPlannedCompletionChange={setPlannedCompletion}
            projectLeadId={projectLeadId}
            onProjectLeadChange={setProjectLeadId}
          />
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className={clsx(
                'w-full px-3 py-2.5 rounded-xl text-sm border',
                'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                'border-gray-200 dark:border-slate-600',
                'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400 cursor-pointer'
              )}
            >
              {PROJECT_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5 inline-flex items-center gap-1.5">
              <HeartHandshake size={11} className="text-teal-500" /> Support & Maintenance Owner
            </label>
            <select
              value={supportOwnerIds[0] || ''}
              onChange={(e) => setSupportOwnerIds(e.target.value ? [e.target.value] : [])}
              className={clsx(
                'w-full px-3 py-2.5 rounded-xl text-sm border',
                'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                'border-gray-200 dark:border-slate-600',
                'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400 cursor-pointer'
              )}
            >
              <option value="">No support owner assigned</option>
              {assignableMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-1">
              The one person in charge after delivery. Changing it replaces the previous owner; they get notified.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
                Support until
              </label>
              <input
                type="date"
                value={supportUntil}
                onChange={(e) => setSupportUntil(e.target.value)}
                className={clsx(
                  'w-full px-3 py-2.5 rounded-xl text-sm border',
                  'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                  'border-gray-200 dark:border-slate-600',
                  'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
                )}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-300 mb-1.5">
                Hosting until
              </label>
              <input
                type="date"
                value={hostingUntil}
                onChange={(e) => setHostingUntil(e.target.value)}
                className={clsx(
                  'w-full px-3 py-2.5 rounded-xl text-sm border',
                  'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100',
                  'border-gray-200 dark:border-slate-600',
                  'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400'
                )}
              />
            </div>
            <p className="col-span-2 text-[11px] text-gray-400 dark:text-slate-500">
              Once this project is Completed, these dates appear on its card counting down in days.
            </p>
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className={clsx(
              'flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors',
              'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600'
            )}>Cancel</button>
            <button type="submit" disabled={!name.trim()} className={clsx(
              'flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all',
              'bg-gradient-to-r from-purple-600 to-blue-600 text-white',
              'hover:from-purple-700 hover:to-blue-700 disabled:opacity-50 disabled:cursor-not-allowed'
            )}>Save Changes</button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ── Main Projects Page ─────────────────────────────────────────────────
export const Projects: React.FC = () => {
  const { projects, deleteProject, updateProject } = useProjectStore();
  const { isAdmin, isManager } = useUserStore();
  const currentUserId = useUserStore((s) => s.user?.id ?? 'guest');
  const assignableMembers = useUserStore((s) => s.assignableMembers);
  const canManage = isAdmin() || isManager();
  const { tasks: boardTasks } = useTaskStore();
  const keepMockData = useSettingsStore((s) => s.keepMockData);

  // Project Value is never in the bulk projects payload (server-enforced —
  // see projectDb.fetchAll) — lazily fetch it per-project, only for
  // projects whose card is actually configured to show it, via the
  // authorized get_project_value() RPC. Cache in state so it's fetched once
  // per project per session, not on every render.
  const [projectValues, setProjectValues] = useState<Record<string, { value: number | null; currency: string | null }>>({});
  useEffect(() => {
    if (keepMockData) return; // mock mode never persists/reads real values
    const toFetch = projects.filter((p) => p.cardDisplay?.value === true && !(p.id in projectValues));
    if (toFetch.length === 0) return;
    toFetch.forEach((p) => {
      projectDb.getValue(p.id, keepMockData).then((res) => {
        if (!res) return;
        setProjectValues((prev) => ({ ...prev, [p.id]: res }));
      });
    });
  }, [projects, keepMockData, projectValues]);
  const globalSearchQuery = useUIStore((s) => s.globalSearchQuery);
  const setGlobalSearchQuery = useUIStore((s) => s.setGlobalSearchQuery);
  const selectedProjectId = useUIStore((s) => s.activeProjectId);
  const setSelectedProjectId = useUIStore((s) => s.setActiveProjectId);
  const { addToast: addToastMain } = useToastStore();
  const [showCreate, setShowCreate] = useState(false);
  const [editProjectId, setEditProjectId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteConfirmInfo, setDeleteConfirmInfo] = useState<{ name: string; taskCount: number } | null>(null);

  // ── Long-press highlight ──────────────────────────────────────────────
  const highlightKey = `project-highlights-${currentUserId}`;
  const [highlightedProjects, setHighlightedProjects] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(highlightKey) || '[]')); } catch { return new Set(); }
  });
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggered = useRef(false);

  const startLongPress = (projectId: string) => {
    longPressTriggered.current = false;
    longPressTimer.current = setTimeout(() => {
      longPressTriggered.current = true;
      setHighlightedProjects((prev) => {
        const next = new Set(prev);
        if (next.has(projectId)) { next.delete(projectId); } else { next.add(projectId); }
        try { localStorage.setItem(highlightKey, JSON.stringify([...next])); } catch {}
        return next;
      });
    }, 500);
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  };

  // ── Sort state — persisted per user; 'custom' defers to drag order ─────
  const sortStorageKey = `project-sort-${currentUserId}`;
  type ProjectSortBy = 'custom' | 'highlighted' | 'createdAt' | 'updatedAt' | 'name';
  const [sortBy, setSortBy] = useState<ProjectSortBy>(() => {
    try { return JSON.parse(localStorage.getItem(sortStorageKey) || 'null')?.sortBy || 'custom'; } catch { return 'custom'; }
  });
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(() => {
    try { return JSON.parse(localStorage.getItem(sortStorageKey) || 'null')?.sortDir || 'desc'; } catch { return 'desc'; }
  });
  useEffect(() => {
    try { localStorage.setItem(sortStorageKey, JSON.stringify({ sortBy, sortDir })); } catch {}
  }, [sortBy, sortDir, sortStorageKey]);

  const sortLabels: Record<ProjectSortBy, string> = {
    custom: 'Custom Order',
    highlighted: 'Highlighted First',
    createdAt: 'Date Created',
    updatedAt: 'Date Updated',
    name: 'Name',
  };
  const [showSortMenu, setShowSortMenu] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setShowSortMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ── Drag-to-reorder state ──────────────────────────────────────────────
  const storageKey = `project-order-${currentUserId}`;
  const [projectOrder, setProjectOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : projects.map((p) => p.id);
    } catch {
      return projects.map((p) => p.id);
    }
  });
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);
  // Track whether a drag actually moved so we can swallow the resulting click
  const didDragRef = useRef(false);

  // Sync order when projects list changes (add/delete)
  useEffect(() => {
    setProjectOrder((prev) => {
      const existingIds = new Set(projects.map((p) => p.id));
      const newIds = projects.map((p) => p.id).filter((id) => !prev.includes(id));
      const merged = [...prev.filter((id) => existingIds.has(id)), ...newIds];
      localStorage.setItem(storageKey, JSON.stringify(merged));
      return merged;
    });
  }, [projects, storageKey]);

  const handleDragStart = (e: React.DragEvent, projectId: string) => {
    dragIdRef.current = projectId;
    didDragRef.current = true;
    setDraggingId(projectId);
    e.dataTransfer.effectAllowed = 'move';
    const ghost = document.createElement('div');
    ghost.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;';
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, 0, 0);
    requestAnimationFrame(() => document.body.removeChild(ghost));
  };

  const handleDragOver = (e: React.DragEvent, projectId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragIdRef.current && dragIdRef.current !== projectId) {
      setDragOverId(projectId);
    }
  };

  const handleDragLeave = (e: React.DragEvent, projectId: string) => {
    // Only clear when leaving the card entirely (not crossing into a child element)
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      if (dragOverId === projectId) setDragOverId(null);
    }
  };

  const handleDrop = (e: React.DragEvent, toId: string) => {
    e.preventDefault();
    const fromId = dragIdRef.current;
    setDragOverId(null);
    setDraggingId(null);
    dragIdRef.current = null;
    if (!fromId || fromId === toId) return;
    setProjectOrder((prev) => {
      const next = [...prev];
      const fromIdx = next.indexOf(fromId);
      const toIdx = next.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, fromId);
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  };

  const handleDragEnd = () => {
    setDragOverId(null);
    setDraggingId(null);
    dragIdRef.current = null;
    // Reset after a tick so the click handler that fires after dragend can check it
    setTimeout(() => { didDragRef.current = false; }, 50);
  };

  // globalSearchQuery is shared with TopBar — typing in either filters the grid
  const filteredProjects = globalSearchQuery.trim()
    ? projects.filter((p) => {
        const q = globalSearchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.status.toLowerCase().includes(q) ||
          p.templateId.toLowerCase().includes(q)
        );
      })
    : projects;

  // Apply the selected sort to the (possibly filtered) list.
  // 'custom' defers to the user's drag order; 'highlighted' pins highlighted
  // projects to the top (custom order as tie-breaker within each group);
  // date/name sorts respect sortDir.
  const customOrderCompare = (a: Project, b: Project) => {
    const ai = projectOrder.indexOf(a.id);
    const bi = projectOrder.indexOf(b.id);
    return (ai === -1 ? 9999 : ai) - (bi === -1 ? 9999 : bi);
  };
  const orderedProjects = [...filteredProjects].sort((a, b) => {
    if (sortBy === 'custom') return customOrderCompare(a, b);
    if (sortBy === 'highlighted') {
      const ah = highlightedProjects.has(a.id) ? 0 : 1;
      const bh = highlightedProjects.has(b.id) ? 0 : 1;
      return ah !== bh ? ah - bh : customOrderCompare(a, b);
    }
    const cmp = sortBy === 'name'
      ? a.name.localeCompare(b.name)
      : new Date(a[sortBy]).getTime() - new Date(b[sortBy]).getTime();
    return sortDir === 'asc' ? cmp : -cmp;
  });

  if (selectedProjectId) {
    return <ProjectDetail projectId={selectedProjectId} onBack={() => setSelectedProjectId(null)} />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100 flex items-center gap-3">
            <FolderKanban size={28} className="text-purple-600 dark:text-purple-400" />
            Projects
          </h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">Manage your team's projects and tasks</p>
        </div>
        {canManage && (
          <button
            onClick={() => setShowCreate(true)}
            className={clsx(
              'w-full sm:w-auto px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2',
              'bg-gradient-to-r from-purple-600 to-blue-600 text-white',
              'shadow-lg shadow-purple-500/30 hover:shadow-xl hover:shadow-purple-500/40',
              'hover:from-purple-700 hover:to-blue-700 transition-all'
            )}
          >
            <Plus size={18} /> New Project
          </button>
        )}
      </div>

      {/* Search + sort — search synced with TopBar global search */}
      {projects.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative max-w-sm w-full sm:flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={globalSearchQuery}
              onChange={(e) => setGlobalSearchQuery(e.target.value)}
              placeholder="Search projects..."
              className={clsx(
                'w-full pl-9 pr-9 py-2 text-sm rounded-xl border',
                'bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100',
                'border-gray-200 dark:border-slate-700',
                'placeholder-gray-400 dark:placeholder-slate-500',
                'focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400 dark:focus:border-purple-500',
                'transition-all'
              )}
            />
            {globalSearchQuery && (
              <button
                onClick={() => setGlobalSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:text-slate-500 dark:hover:text-slate-300"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div ref={sortMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setShowSortMenu((v) => !v)}
                className={clsx(
                  'flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                  'bg-white border border-gray-200 text-gray-700',
                  'dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200',
                  'hover:border-purple-400 dark:hover:border-purple-500',
                  showSortMenu && 'border-purple-500 dark:border-purple-500'
                )}
              >
                {sortLabels[sortBy]}
                <ChevronDown size={14} className={clsx('transition-transform', showSortMenu && 'rotate-180')} />
              </button>

              {showSortMenu && (
                <div className={clsx(
                  'absolute top-full left-0 mt-2 w-44 rounded-xl shadow-xl overflow-hidden z-50 py-1',
                  'bg-white border border-gray-200',
                  'dark:bg-slate-800 dark:border-slate-700'
                )}>
                  {(Object.keys(sortLabels) as ProjectSortBy[]).map((key) => {
                    const isSelected = sortBy === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => { setSortBy(key); setShowSortMenu(false); }}
                        className={clsx(
                          'w-full flex items-center gap-2 px-3 py-2 text-left text-sm transition-colors',
                          isSelected
                            ? 'bg-purple-50 text-purple-700 font-semibold dark:bg-purple-900/20 dark:text-purple-300'
                            : 'text-gray-700 hover:bg-gray-50 dark:text-slate-200 dark:hover:bg-slate-700/50'
                        )}
                      >
                        <Check size={14} className={clsx(isSelected ? 'opacity-100' : 'opacity-0', 'flex-shrink-0')} />
                        {sortLabels[key]}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {sortBy !== 'custom' && sortBy !== 'highlighted' && (
              <button
                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                title={sortDir === 'asc' ? 'Ascending — click for descending' : 'Descending — click for ascending'}
                className={clsx(
                  'p-2 rounded-xl border transition-colors',
                  'bg-white border-gray-200 text-gray-600 hover:border-purple-400 hover:text-purple-600',
                  'dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-purple-500 dark:hover:text-purple-400'
                )}
              >
                {sortDir === 'asc' ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Project grid */}
      {projects.length === 0 ? (
        <div className="py-20 text-center">
          <FolderKanban size={48} className="mx-auto text-gray-300 dark:text-slate-600 mb-3" />
          <p className="text-lg font-medium text-gray-400 dark:text-slate-500">No projects yet</p>
          <p className="text-sm text-gray-400 dark:text-slate-500 mt-1">Create a project to organize your team's work</p>
          {canManage && (
            <button
              onClick={() => setShowCreate(true)}
              className={clsx(
                'mt-5 px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2',
                'bg-gradient-to-r from-purple-600 to-blue-600 text-white',
                'shadow-lg shadow-purple-500/30 hover:shadow-xl hover:shadow-purple-500/40',
                'hover:from-purple-700 hover:to-blue-700 transition-all'
              )}
            >
              <Plus size={18} /> Create Your First Project
            </button>
          )}
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="py-16 text-center">
          <Search size={36} className="mx-auto text-gray-300 dark:text-slate-600 mb-3" />
          <p className="text-base font-medium text-gray-400 dark:text-slate-500">No projects match &ldquo;{globalSearchQuery}&rdquo;</p>
          <button onClick={() => setGlobalSearchQuery('')} className="mt-3 text-sm text-purple-600 dark:text-purple-400 hover:underline">Clear search</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {orderedProjects.map((project) => {
            const sc = statusConfig[project.status];
            const totalHours = project.tasks.reduce((sum, t) => sum + t.estimatedHours, 0);
            const members = [...new Set(project.tasks.flatMap((t) => getAssigneeIds(t)))] as string[];
            const isDraggingThis = draggingId === project.id;
            const isDropTarget = dragOverId === project.id;
            const isHighlighted = highlightedProjects.has(project.id);

            return (
              <div
                key={project.id}
                draggable={sortBy === 'custom'}
                onDragStart={(e) => handleDragStart(e, project.id)}
                onDragOver={(e) => handleDragOver(e, project.id)}
                onDrop={(e) => handleDrop(e, project.id)}
                onDragEnd={handleDragEnd}
                onDragLeave={(e) => handleDragLeave(e, project.id)}
                onMouseDown={() => startLongPress(project.id)}
                onMouseUp={cancelLongPress}
                onMouseLeave={cancelLongPress}
                onTouchStart={() => startLongPress(project.id)}
                onTouchEnd={cancelLongPress}
                onTouchMove={cancelLongPress}
                className={clsx(
                  'relative rounded-2xl border text-left transition-all duration-150 group',
                  sortBy === 'custom' && 'cursor-grab active:cursor-grabbing',
                  isHighlighted
                    ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-400 dark:border-amber-500 ring-2 ring-amber-400/40 shadow-lg shadow-amber-500/10'
                    : 'bg-white dark:bg-slate-800/50',
                  !isHighlighted && (isDropTarget
                    ? 'border-purple-400 dark:border-purple-500 ring-2 ring-purple-400/40 shadow-lg shadow-purple-500/20 scale-[1.02]'
                    : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600 hover:shadow-lg'),
                  isDraggingThis && 'opacity-30 scale-95 shadow-none',
                )}
              >
                {/* Grip handle — visual affordance only; dragging is handled by the card div */}
                {sortBy === 'custom' && (
                  <div className="absolute left-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity text-gray-300 dark:text-slate-600 z-10 select-none pointer-events-none">
                    <GripVertical size={16} />
                  </div>
                )}
              <button
                onClick={() => { if (didDragRef.current) return; if (longPressTriggered.current) { longPressTriggered.current = false; return; } setSelectedProjectId(project.id); }}
                className="w-full p-5 pl-7 text-left cursor-inherit"
              >
                <div className="flex items-start mb-3">
                  <div className="flex items-center gap-3 pr-14">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: `${project.color}15`, color: project.color }}
                    >
                      {getTemplateIcon(project.templateId, 20)}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-slate-100 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                        {project.name}
                      </h3>
                      {project.cardDisplay?.status !== false && (
                        <span className={clsx('text-[10px] font-semibold px-2 py-0.5 rounded-full', sc.bg, sc.color)}>
                          {sc.label}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {project.description && (
                  <p className="text-xs text-gray-500 dark:text-slate-400 line-clamp-2 mb-2">{project.description}</p>
                )}

                {/* Extra info: template type + date */}
                <div className="flex items-center gap-2 mb-3 text-[10px] text-gray-400 dark:text-slate-500">
                  <span className="capitalize">{project.templateId.replace('-', ' ')}</span>
                  <span>&middot;</span>
                  <span>{new Date(project.createdAt).toLocaleDateString()}</span>
                  {members.length > 0 && (
                    <>
                      <span>&middot;</span>
                      <span>{members.length} member{members.length !== 1 ? 's' : ''}</span>
                    </>
                  )}
                </div>

                {/* Configurable card fields — Project Value / Progress / Project Manager /
                    Project Type / Planned Completion. Each only renders when this
                    project's Card Display config explicitly turns it on; a project
                    that has never been configured (cardDisplay undefined) renders
                    none of these, exactly as before this feature. */}
                {(() => {
                  const cd = project.cardDisplay;
                  const showValue = cd?.value === true;
                  const showProgress = cd?.progress === true;
                  const showPM = cd?.projectManager === true;
                  const showType = cd?.projectType === true;
                  const showDue = cd?.plannedCompletion === true && !!project.plannedCompletionDate;
                  const showSupportDates = project.status === 'completed' && !!(project.supportUntil || project.hostingUntil);
                  if (!showValue && !showProgress && !showPM && !showType && !showDue && !showSupportDates) return null;
                  const pv = projectValues[project.id];
                  const stats = showProgress ? getProjectTaskStats(project, boardTasks) : null;
                  // Prefer the explicitly assigned Project Lead; projects
                  // without one keep showing the creator (legacy behaviour).
                  const lead = project.projectLeadId
                    ? assignableMembers.find((m) => m.id === project.projectLeadId)
                    : undefined;
                  const pm = showPM ? (lead || assignableMembers.find((m) => m.id === project.createdBy)) : null;
                  return (
                    <div className="mb-3 space-y-1.5">
                      {(showType || showDue) && (
                        <div className="flex items-center gap-2">
                          {showType && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-700/50 dark:text-slate-300 capitalize">
                              {project.projectType || 'internal'}
                            </span>
                          )}
                          {showDue && (
                            <span className="text-[10px] text-gray-400 dark:text-slate-500">
                              Due: {new Date(project.plannedCompletionDate!).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      )}
                      {showValue && pv && pv.value !== null && (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-slate-200">
                          <Wallet size={12} className="text-purple-500" />
                          {new Intl.NumberFormat(undefined, { style: 'currency', currency: pv.currency || 'ZAR' }).format(pv.value)}
                        </div>
                      )}
                      {showProgress && stats && stats.completionPct !== null && (
                        <div>
                          <div className="flex items-center justify-between text-[10px] text-gray-400 dark:text-slate-500 mb-0.5">
                            <span>Progress</span>
                            <span>{stats.completionPct}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden">
                            <div className="h-full bg-purple-500 rounded-full transition-all" style={{ width: `${stats.completionPct}%` }} />
                          </div>
                          <div className="text-[10px] text-gray-400 dark:text-slate-500 mt-0.5">
                            {stats.completed} / {stats.total} Tasks Completed
                          </div>
                        </div>
                      )}
                      {project.status === 'completed' && (project.supportUntil || project.hostingUntil) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-medium text-teal-700 dark:text-teal-300">
                          {project.supportUntil && (
                            <span>Support: {daysLeftLabel(project.supportUntil)}</span>
                          )}
                          {project.hostingUntil && (
                            <span>Hosting: {daysLeftLabel(project.hostingUntil)}</span>
                          )}
                        </div>
                      )}
                      {showPM && pm && (
                        <div className="text-[11px] text-gray-400 dark:text-slate-500">
                          {lead ? 'Project Lead' : 'Project Manager'}: <span className="text-gray-600 dark:text-slate-300 font-medium">{pm.name}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {project.cardDisplay?.taskCompletion !== false && (
                      <>
                        <span className="text-xs text-gray-400 dark:text-slate-500 flex items-center gap-1">
                          <Layers size={12} /> {project.tasks.length} tasks
                        </span>
                        <span className="text-xs text-gray-400 dark:text-slate-500 flex items-center gap-1">
                          <Clock size={12} /> {totalHours}h
                        </span>
                      </>
                    )}
                  </div>
                  {/* Member avatars with tooltip */}
                  {project.cardDisplay?.team !== false && members.length > 0 && (() => {
                    const memberInfos: MemberInfo[] = members.map((uid) => {
                      const p = assignableMembers.find((t) => t.id === uid);
                      if (!p) return null;
                      // Only the project creator is "Owner"; everyone else is a "Member"
                      const isCreator = uid === project.createdBy;
                      return {
                        id: p.id,
                        name: p.name,
                        avatar: p.avatar,
                        role: isCreator ? 'owner' as const : 'member' as const,
                      };
                    }).filter(Boolean) as MemberInfo[];
                    // Sort so owner appears first
                    memberInfos.sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : 0));
                    return (
                      <MemberTooltip
                        members={memberInfos}
                        canInvite={false}
                      />
                    );
                  })()}
                </div>
              </button>

              {/* Company logo badge — floats in the card's top-right corner, above the button */}
              {renderProjectLogo(project, 'w-[47px] h-[47px] absolute top-2.5 right-2.5 pointer-events-none z-10')}

              {/* Edit / Delete — floats in the card's bottom-right corner */}
              {canManage && (
                <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1 z-10">
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => { e.stopPropagation(); setEditProjectId(project.id); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setEditProjectId(project.id); } }}
                    className="p-1.5 rounded-lg opacity-0 group-hover:opacity-100 bg-white/90 dark:bg-slate-800/90 hover:bg-blue-100 dark:hover:bg-blue-900/30 text-gray-400 hover:text-blue-500 dark:hover:text-blue-400 transition-all shadow-sm"
                    title="Edit project"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirmId(project.id);
                      setDeleteConfirmInfo({ name: project.name, taskCount: project.tasks.length });
                    }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setDeleteConfirmId(project.id); setDeleteConfirmInfo({ name: project.name, taskCount: project.tasks.length }); } }}
                    className="p-1.5 rounded-lg opacity-0 group-hover:opacity-100 bg-white/90 dark:bg-slate-800/90 hover:bg-red-100 dark:hover:bg-red-900/30 text-gray-400 hover:text-red-500 dark:hover:text-red-400 transition-all shadow-sm"
                    title="Delete project"
                  >
                    <Trash2 size={14} />
                  </span>
                </div>
              )}
              </div>
            );
          })}

          {/* Add Project card */}
          {canManage && (
            <button
              onClick={() => setShowCreate(true)}
              className={clsx(
                'p-5 rounded-2xl border-2 border-dashed text-center transition-all group',
                'flex flex-col items-center justify-center gap-3 min-h-[180px]',
                'border-gray-300 dark:border-slate-600',
                'hover:border-purple-400 dark:hover:border-purple-500',
                'hover:bg-purple-50/50 dark:hover:bg-purple-900/10',
                'hover:shadow-lg'
              )}
            >
              <div className={clsx(
                'w-12 h-12 rounded-xl flex items-center justify-center',
                'bg-gray-100 dark:bg-slate-700/50',
                'group-hover:bg-purple-100 dark:group-hover:bg-purple-900/30',
                'transition-colors'
              )}>
                <Plus size={24} className="text-gray-400 dark:text-slate-500 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-500 dark:text-slate-400 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                  Add Project
                </p>
                <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5">
                  Choose a template to get started
                </p>
              </div>
            </button>
          )}
        </div>
      )}

      <CreateProjectModal isOpen={showCreate} onClose={() => setShowCreate(false)} />

      {/* Delete confirmation modal */}
      {deleteConfirmId && deleteConfirmInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => { setDeleteConfirmId(null); setDeleteConfirmInfo(null); }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-8 w-full max-w-md z-10 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center mx-auto mb-5">
              <Trash2 size={28} className="text-red-500 dark:text-red-400" />
            </div>
            <h3 className="text-xl font-bold text-gray-900 dark:text-slate-100 mb-2">Delete Project?</h3>
            <p className="text-sm text-gray-500 dark:text-slate-400 mb-6">
              Are you sure you want to delete "<strong className="text-gray-700 dark:text-slate-200">{deleteConfirmInfo.name}</strong>" and all its {deleteConfirmInfo.taskCount} tasks? This action cannot be undone.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={() => { setDeleteConfirmId(null); setDeleteConfirmInfo(null); }}
                className="px-6 py-2.5 rounded-lg text-sm font-medium bg-transparent hover:bg-gray-100 text-gray-600 border border-gray-300 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const name = deleteConfirmInfo.name;
                  try { deleteProject(deleteConfirmId); } catch (err) { console.error('[Projects] deleteProject error:', err); }
                  setDeleteConfirmId(null); setDeleteConfirmInfo(null);
                  addToastMain({ type: 'success', title: 'Project deleted', message: `"${name}" has been deleted.`, duration: 4000 });
                }}
                className="px-6 py-2.5 rounded-lg text-sm font-medium bg-red-500 hover:bg-red-600 text-white transition-colors"
              >
                Delete Project
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Project Modal */}
      {editProjectId && (() => {
        const proj = projects.find((p) => p.id === editProjectId);
        return proj ? (
          <EditProjectModal
            project={{
              id: proj.id, name: proj.name, description: proj.description, status: (proj as any).status || 'active', icon: proj.icon, templateId: proj.templateId,
              attachments: proj.attachments, links: proj.links,
              valueVisibility: proj.valueVisibility, valueVisibleUserIds: proj.valueVisibleUserIds, cardDisplay: proj.cardDisplay,
              projectType: proj.projectType, projectLeadId: proj.projectLeadId, plannedStartDate: proj.plannedStartDate, plannedCompletionDate: proj.plannedCompletionDate,
              supportUntil: proj.supportUntil, hostingUntil: proj.hostingUntil,
              supportOwnerId: proj.supportOwnerId, supportOwnerIds: proj.supportOwnerIds,
            }}
            onClose={() => setEditProjectId(null)}
            onSave={(id, updates) => updateProject(id, updates as any)}
          />
        ) : null;
      })()}
    </div>
  );
};
