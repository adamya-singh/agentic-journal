import { redirect } from 'next/navigation';
import { redirectTarget } from '@/components/media/hub/url';

// The feed is the Pretrain tab of /media now (and Unwind's clips with ?track=unwind).
export default async function FeedRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(redirectTarget('feed', await searchParams));
}
