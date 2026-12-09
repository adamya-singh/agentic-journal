import { redirect } from 'next/navigation';
import { redirectTarget } from '@/components/media/hub/url';

// Unwind is a tab of /media now. /media/unwind/watch stays the player.
export default function UnwindRedirect() {
  redirect(redirectTarget('unwind'));
}
