import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabase/server';

// Landing for magic links and Google sign-in: swap the one-time code for a session cookie, then go where the user was heading.
// New accounts (Google included) are sent on to /welcome by the home page / middleware when onboarding isn't done.
// Any failure goes back to /login with a reason the page can show.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = url.searchParams.get('next') || '/';
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const back = (reason: string) => NextResponse.redirect(new URL(`/login?e=${reason}&next=${encodeURIComponent(safeNext)}`, url.origin));
  if (url.searchParams.get('error')) return back(url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'oauth');
  const code = url.searchParams.get('code');
  if (!code) return back('nocode');
  const { error } = await sbServer().auth.exchangeCodeForSession(code);
  if (error) { console.error('auth callback', error.message); return back('oauth'); }
  return NextResponse.redirect(new URL(safeNext, url.origin));
}
