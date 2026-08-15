/** Shared domain types for Zync v1 (brief wins over PRD cuts). */

/** v1: Private | Entire group only. Selected-members deferred. */
export type VisibilityLevel = 'private' | 'group';

export type MemberRole = 'owner' | 'member';
export type MemberStatus = 'active' | 'left';

export type JoinRequestStatus = 'pending' | 'approved' | 'denied';

export type ActivityType = 'workout' | 'run' | 'walk' | 'gym' | 'custom';

export type CameraFacing = 'rear' | 'front';

export type CycleCoarseStatus =
  | 'period_window'
  | 'follicular'
  | 'ovulation_window'
  | 'luteal'
  | 'low_energy'
  | 'none';

export type InboxKind =
  | 'nudge'
  | 'invite'
  | 'activity'
  | 'weekly_recap'
  | 'system';

export interface Profile {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  onboarding_complete: boolean;
  deleted_at: string | null;
  created_at: string;
}

export interface Group {
  id: string;
  name: string;
  emoji: string | null;
  owner_id: string;
  timezone: string;
  open_invite_default: boolean;
  weekly_target: number;
  created_at: string;
}

export interface GroupMember {
  id: string;
  group_id: string;
  user_id: string;
  role: MemberRole;
  status: MemberStatus;
  joined_at: string;
  profile?: Profile | null;
}

export interface Invite {
  id: string;
  group_id: string;
  code: string;
  created_by: string;
  max_uses: number;
  use_count: number;
  expires_at: string;
  open_invite: boolean;
  created_at: string;
}

export interface JoinRequest {
  id: string;
  invite_id: string | null;
  group_id: string;
  user_id: string;
  status: JoinRequestStatus;
  created_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  profile?: Profile | null;
}

export interface Activity {
  id: string;
  group_id: string;
  user_id: string;
  activity_type: ActivityType;
  custom_label: string | null;
  notes: string | null;
  duration_minutes: number | null;
  verified: boolean;
  log_started_at: string;
  captured_at: string | null;
  created_at: string;
  profile?: Profile | null;
  media?: ActivityMedia[];
}

export interface ActivityMedia {
  id: string;
  activity_id: string;
  storage_path: string;
  camera_facing: CameraFacing;
  signed_url?: string | null;
  created_at: string;
}

export interface MoodEntry {
  id: string;
  user_id: string;
  mood_score: number;
  note: string | null;
  entry_date: string;
  visibility: VisibilityLevel;
  group_id: string | null;
  created_at: string;
  updated_at: string;
  profile?: Profile | null;
}

export interface CycleEvent {
  id: string;
  user_id: string;
  started_on: string;
  ended_on: string | null;
  coarse_status: CycleCoarseStatus;
  symptoms: string | null;
  /** When shared: only expose coarse status + optional low_energy flag. */
  share_low_energy_only: boolean;
  visibility: VisibilityLevel;
  group_id: string | null;
  created_at: string;
  updated_at: string;
  profile?: Profile | null;
}

export interface ShareSetting {
  id: string;
  user_id: string;
  group_id: string;
  field_key: 'mood' | 'cycle';
  visibility: VisibilityLevel;
  updated_at: string;
}

export interface Nudge {
  id: string;
  group_id: string;
  from_user_id: string;
  to_user_id: string;
  message: string;
  created_at: string;
  responded_at: string | null;
  response: 'on_it' | null;
}

export interface NotificationPrefs {
  user_id: string;
  activity_posted: boolean;
  nudged: boolean;
  invite: boolean;
  weekly_recap: boolean;
  mood_cycle_digest: boolean;
  marketing: boolean;
}

export interface Streak {
  user_id: string;
  group_id: string;
  current_streak: number;
  longest_streak: number;
  last_completed_week_start: string | null;
}

export interface InboxItem {
  id: string;
  user_id: string;
  kind: InboxKind;
  title: string;
  body: string;
  group_id: string | null;
  related_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface PushToken {
  user_id: string;
  token: string;
  platform: string;
  updated_at: string;
}

/** Capture window for verified proof (seconds). */
export const VERIFIED_CAPTURE_WINDOW_SEC = 120;

/** Invite defaults from locked brief. */
export const INVITE_DEFAULT_MAX_USES = 5;
export const INVITE_MAX_USES_CAP = 5;
export const INVITE_EXPIRY_HOURS = 48;
export const GROUP_MAX_MEMBERS = 6;
export const NUDGE_DAILY_LIMIT = 3;
export const WEEKLY_TARGET_MIN = 1;
export const WEEKLY_TARGET_MAX = 14;
export const WEEKLY_TARGET_DEFAULT = 3;

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  workout: 'Workout',
  run: 'Run',
  walk: 'Walk',
  gym: 'Gym',
  custom: 'Custom',
};

export const MEDICAL_DISCLAIMER =
  'Zync is not a medical device and does not provide diagnostic or treatment advice. Mood and cycle tools are for personal awareness only.';
