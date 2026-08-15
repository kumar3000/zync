import { supabase } from '@/lib/supabase';

export type DeleteAccountResult = {
  softDeleted: true;
  anonymized: boolean;
  anonymizeError?: string;
};

/**
 * Soft-delete then anonymize. Soft-delete always signs the user out.
 * Anonymize failures are returned (not swallowed) so the ≤30-day claim is honest.
 */
export async function deleteAccount(): Promise<DeleteAccountResult> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  const { error } = await supabase.rpc('soft_delete_account');
  if (error) throw error;

  let anonymized = false;
  let anonymizeError: string | undefined;

  const { data, error: anonError } = await supabase.functions.invoke(
    'anonymize-account',
    { body: { user_id: user.id } },
  );

  if (anonError) {
    anonymizeError = anonError.message;
  } else if (data && typeof data === 'object' && 'error' in data && data.error) {
    anonymizeError = String((data as { error: string }).error);
  } else {
    anonymized = true;
  }

  await supabase.auth.signOut();

  return { softDeleted: true, anonymized, anonymizeError };
}
