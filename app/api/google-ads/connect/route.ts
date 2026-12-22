import {instagramOwner as socialOwner} from '../../../lib/instagram-account';
import {adsReturn, forgetGoogleAds, googleAdsStatus, startGoogleAds} from '../../../lib/google-ads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'};

async function handle(request: Request) {
  const url = new URL(request.url);
  const post = request.method === 'POST';
  const start = post && url.searchParams.has('authorize');
  try {
    if (post && request.headers.get('origin') !== url.origin) return new Response(null, {status: 403, headers});
    const owner = await socialOwner();
    if (!owner) return new Response(null, {status: 403, headers});
    if (start) {
      const email = (await request.formData()).get('email');
      if (typeof email !== 'string') return adsReturn('failed');
      const location = await startGoogleAds(owner, url.origin, email.trim());
      return new Response(null, {status: 303, headers: {...headers, location}});
    }
    if (post) {
      await forgetGoogleAds(owner);
      return Response.json({saved: false}, {headers});
    }
    return Response.json(await googleAdsStatus(owner, url.origin), {headers});
  } catch {
    return start ? adsReturn('failed') : new Response(null, {status: 503, headers});
  }
}
export const GET = handle, POST = handle;
