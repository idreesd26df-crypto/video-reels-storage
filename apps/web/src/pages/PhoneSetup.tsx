import { useState } from 'react';
import { Apple, Smartphone, Send, Copy } from 'lucide-react';
import { functionsUrl, isIos } from '../lib/phone';
import { go } from '../lib/router';
import { useToast } from '../ui/kit';

/** Step-by-step setup for every way to save from a phone, with the values to paste filled in. */
export function PhoneSetupPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'iphone' | 'android' | 'telegram'>(isIos() ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'iphone');
  const url = `${functionsUrl('quick-save')}?format=text`;
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => toast('Copied'), () => toast('Copy failed', 'error'));
  const Val = ({ v }: { v: string }) => <span className="row"><code className="ellipsis">{v}</code><button className="btn btn-ghost btn-icon" onClick={() => copy(v)} aria-label="Copy"><Copy /></button></span>;
  return (
    <div className="page page-narrow">
      <header className="page-head"><div><h1>Save from your phone</h1><p className="muted">Pick your phone. Each way ends up in the library's Inbox.</p></div></header>
      <div className="segmented" role="tablist" aria-label="Phone">
        <button role="tab" aria-selected={tab === 'iphone'} onClick={() => setTab('iphone')}><Apple /> iPhone</button>
        <button role="tab" aria-selected={tab === 'android'} onClick={() => setTab('android')}><Smartphone /> Android</button>
        <button role="tab" aria-selected={tab === 'telegram'} onClick={() => setTab('telegram')}><Send /> Telegram</button>
      </div>

      {tab === 'iphone' && (
        <div className="stack">
          <section className="card stack">
            <h2>1. Add the app to your Home Screen</h2>
            <p className="muted">Open this page in Safari, tap Share, then Add to Home Screen. Open it from the Home Screen to turn on alerts in Settings.</p>
          </section>
          <section className="card stack">
            <h2>2. Make a save key</h2>
            <p className="muted">In <button className="link-btn" onClick={() => go('settings')}>Settings</button>, Save keys, tap Make a key and copy it. You'll paste it into the Shortcuts below.</p>
            <div className="stack-xs small"><span className="label">Save address</span><Val v={url} /></div>
          </section>
          <section className="card stack">
            <h2>3. Shortcut for the Share menu</h2>
            <ol className="steps">
              <li>Open the Shortcuts app, tap +, and name it <strong>Save to Video Library</strong>.</li>
              <li>Tap the info button and turn on <strong>Show in Share Sheet</strong>. Set it to receive URLs and Text.</li>
              <li>Add <strong>Get Contents of URL</strong>. Paste the save address. Tap Show More: Method <strong>POST</strong>; add a header <code>x-save-key</code> with your key; Request Body <strong>JSON</strong> with <code>text</code> set to <strong>Shortcut Input</strong> and <code>saved_via</code> set to <code>share</code>.</li>
              <li>Add <strong>Show Notification</strong> and set it to <strong>Contents of URL</strong>. It shows "Saved to the Inbox…" or who saved it before.</li>
            </ol>
            <p className="faint small">Use it: in TikTok, Instagram or YouTube tap Share, then Save to Video Library (you may need to tap More the first time).</p>
          </section>
          <section className="card stack">
            <h2>4. Save without the Share menu: Back Tap or the Action button</h2>
            <ol className="steps">
              <li>Duplicate the Shortcut above and name it <strong>Save copied link</strong>. Turn off Show in Share Sheet.</li>
              <li>Add <strong>Get Clipboard</strong> at the top, and set <code>text</code> in the JSON to <strong>Clipboard</strong>, and <code>saved_via</code> to <code>shortcut</code>.</li>
              <li><strong>Back Tap:</strong> Settings, Accessibility, Touch, Back Tap, Double Tap (or Triple Tap), then pick Save copied link.</li>
              <li><strong>Action button</strong> (iPhone 15 Pro or later): Settings, Action Button, swipe to Shortcut, pick Save copied link.</li>
            </ol>
            <p className="faint small">Use it: tap Copy link in any app, then double-tap the back of the phone. A notification confirms the save.</p>
          </section>
          <section className="card stack">
            <h2>Or copy and paste</h2>
            <p className="muted">Copy the link, open the app, tap <button className="link-btn" onClick={() => go('save')}>Paste copied link</button>. iPhone shows a small Paste bubble to tap each time.</p>
          </section>
        </div>
      )}

      {tab === 'android' && (
        <div className="stack">
          <section className="card stack">
            <h2>Easiest: install this web app</h2>
            <p className="muted">Open this page in Chrome, tap the menu, then <strong>Install app</strong> (or Add to Home screen). Video Library then shows up in every app's Share menu: tap Share, pick Video Library, tap Save to Inbox.</p>
          </section>
          <section className="card stack">
            <h2>Faster: the Android app (optional)</h2>
            <ol className="steps">
              <li>Get <code>video-library-android-0.4.2.apk</code> from the download page onto the phone and open it. Android asks you to allow installs from that app (Chrome or Files) once.</li>
              <li>Open Video Library Saver. The save address is already filled in: paste a save key (Settings, Save keys) and tap Save settings.</li>
              <li>Share any video to <strong>Video Library</strong>: it saves at once and shows a small confirmation, no screen to tap through.</li>
              <li>Pull down Quick Settings, tap the pencil, and drag the <strong>Save link</strong> tile up. Copy a link, pull down, tap the tile.</li>
            </ol>
            <div className="stack-xs small"><span className="label">Save address</span><Val v={functionsUrl('quick-save')} /></div>
            <p className="faint small">From 2027, Google plans to check app developers before sideloaded apps install, region by region; a free account covers a small group of devices. If the app stops installing, the web app above still works.</p>
          </section>
        </div>
      )}

      {tab === 'telegram' && (
        <section className="card stack">
          <h2>Telegram bot (any phone)</h2>
          <ol className="steps">
            <li>In <button className="link-btn" onClick={() => go('settings')}>Settings</button>, tap Link Telegram and send the code to the bot.</li>
            <li>Then send or share any TikTok, Instagram or YouTube link to the bot. It saves it and shows tag buttons to tap.</li>
          </ol>
        </section>
      )}
    </div>
  );
}
