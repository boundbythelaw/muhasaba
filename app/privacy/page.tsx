import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy · Muhasaba" };

/** Plain privacy notice, linked from the Google sign-in screen and the app. */
export default function Privacy() {
  return (
    <main className="privacy">
      <h1>Privacy</h1>
      <p><b>Muhasaba</b> is a personal self-accountability app (salah, Qur&apos;an, productivity, health, journal).</p>
      <h2>What we collect</h2>
      <ul>
        <li>If you sign in with Google: your Google account ID, name, email address and profile picture. Muhasaba does not ask for access to your Gmail, Drive, contacts or anything else in your Google account.</li>
        <li>If you sign in, the days you record in the app are stored on Muhasaba&apos;s server (Cloudflare) so they can sync between your devices.</li>
        <li>Without signing in, everything stays on your device.</li>
      </ul>
      <h2>What we do with it</h2>
      <ul>
        <li>Only to show your own records back to you on your devices. Nothing is sold, shared, used for ads, or shown to anyone else.</li>
        <li>Sign-in uses a secure, HttpOnly cookie. Data travels over HTTPS.</li>
      </ul>
      <h2>Deleting</h2>
      <p>In the app, Record → Account &amp; sync → “Delete my synced copy” removes your data from the server immediately. You can also revoke Muhasaba at <a href="https://myaccount.google.com/connections">myaccount.google.com/connections</a>.</p>
      <h2>Contact</h2>
      <p>Questions: the support email shown on the Google sign-in screen.</p>
      <p><a href="/">← Back to Muhasaba</a></p>
    </main>
  );
}
