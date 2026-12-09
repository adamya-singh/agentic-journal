import { redirect } from 'next/navigation';
import { redirectTarget } from '@/components/media/hub/url';

// The taste card is a sheet over the Unwind tab of /media now.
export default function TasteRedirect() {
  redirect(redirectTarget('taste'));
}
