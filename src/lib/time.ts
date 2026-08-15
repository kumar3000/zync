import {
  addDays,
  differenceInSeconds,
  formatISO,
  startOfWeek,
} from 'date-fns';
import {
  INVITE_EXPIRY_HOURS,
  VERIFIED_CAPTURE_WINDOW_SEC,
} from '@/types';

/**
 * Week boundary helper (Mon–Sun).
 * Server uses group timezone via group_week_start(); client uses this for display
 * when TZ libs are unavailable — prefer UTC Monday for local progress UI fallback.
 */
export function utcWeekStart(date: Date = new Date()): Date {
  return startOfWeek(date, { weekStartsOn: 1 });
}

export function utcWeekStartISO(date: Date = new Date()): string {
  return formatISO(utcWeekStart(date), { representation: 'date' });
}

export function inviteExpiresAt(from: Date = new Date()): Date {
  return addDays(from, INVITE_EXPIRY_HOURS / 24);
}

export function captureWindowRemainingSec(
  logStartedAt: string | Date,
  now: Date = new Date(),
): number {
  const start =
    typeof logStartedAt === 'string' ? new Date(logStartedAt) : logStartedAt;
  const elapsed = differenceInSeconds(now, start);
  return Math.max(0, VERIFIED_CAPTURE_WINDOW_SEC - elapsed);
}

export function isWithinCaptureWindow(logStartedAt: string | Date): boolean {
  return captureWindowRemainingSec(logStartedAt) > 0;
}

/** Local calendar day key for once-daily mood. */
export function localCalendarDay(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateInviteCode(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
