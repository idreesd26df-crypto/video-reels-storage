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
  const Val = ({ v }: { v: string }) => <span className="row" style={{ minWidth: 0 }}><code className="ellipsis">{v}</code><button className="btn btn-ghost btn-icon" onClick={() => copy(v)} aria-label="Copy"><Copy /></button></span>;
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
            <h2>3. One Shortcut: save, or add to Competitors</h2>
            <ol className="steps">
              <li>Open the Shortcuts app, tap +, and name it <strong>Video Library</strong>.</li>
              <li>Tap the info button and turn on <strong>Show in Share Sheet</strong>. Set it to receive URLs and Text. For "If there's no input", pick <strong>Get Clipboard</strong>, so it also works on a copied link.</li>
              <li>Add <strong>Text</strong> and paste your save key into it.</li>
              <li>Add <strong>Choose from Menu</strong> with two choices: <strong>Save to library</strong> and <strong>Add to Competitors</strong>.</li>
              <li>Under Save to library, add <strong>Get Contents of URL</strong>. Paste the save address. Tap Show More: Method <strong>POST</strong>; add a header <code>x-save-key</code> set to the <strong>Text</strong> from step 3; Request Body <strong>JSON</strong> with <code>text</code> set to <strong>Shortcut Input</strong> and <code>saved_via</code> set to <code>share</code>.</li>
              <li>Under Add to Competitors, add the same action, but in the JSON put <code>text</code> and a <strong>Boolean</strong> called <code>competitor</code> set to true.</li>
              <li>After the menu, add <strong>Show Notification</strong> and set it to <strong>Menu Result</strong>. It says what was saved, or why not.</li>
            </ol>
            <p className="faint small">Use it: in TikTok, Instagram, Douyin, RedNote or another video app tap Share, then Video Library (tap More the first time). If a link doesn't say who made the video, open the creator's profile and share that link instead.</p>
          </section>
          <section className="card stack">
            <h2>4. A floating button over every app</h2>
            <p className="muted">Apple lets no app put its own icon over other apps. AssistiveTouch is the iPhone's own floating button, and it can start your Shortcut. Copy the video's link, then tap the button.</p>
            <ol className="steps">
              <li>Settings, Accessibility, Touch, <strong>AssistiveTouch</strong>: turn it on.</li>
              <li>Under Custom Actions, tap <strong>Double-Tap</strong> (or Long Press) and pick <strong>Video Library</strong> from the Shortcuts at the bottom of the list.</li>
              <li>No floating button wanted? <strong>Back Tap:</strong> Settings, Accessibility, Touch, Back Tap, Double Tap, Video Library. <strong>Action button</strong> (iPhone 15 Pro or later): Settings, Action Button, swipe to Shortcut, Video Library.</li>
            </ol>
          </section>
          <section className="card stack">
            <h2>5. Auto scroll and downloads</h2>
            <ul className="steps">
              <li><strong>Auto scroll:</strong> on an iPhone no app may swipe inside another app, so use the app's own. TikTok: hold a finger on a video, then Auto scroll. Instagram Reels: the three dots, then Auto scroll. Douyin, Kuaishou and RedNote call it 自动连播. Not every account has it yet.</li>
              <li><strong>Download:</strong> open the video in the free Orion browser with our extension. The steps are on the <a href="./download#iphone">download page</a>.</li>
            </ul>
          </section>
          <section className="card stack">
            <h2>Give the Shortcut to friends</h2>
            <p className="muted">In the Shortcut's info, open <strong>Setup</strong> and add a question for the Text with the save key. Then share it with <strong>Copy iCloud Link</strong>. Each friend is asked for their own key. Without that question your own key goes along with it.</p>
            <p className="faint small">We had no iPhone to try these steps on. If a name differs on yours, tell the owner of the library.</p>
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
            <h2>Best: the Android app, with a floating icon</h2>
            <ol className="steps">
              <li>Get the Android app (APK) from the <a href="./download#android">download page</a> and open it. Android asks once to allow installs from that app (Chrome or Files).</li>
              <li>Open Video Library Saver and press <strong>Connect this phone</strong>. Your library opens; press <strong>Connect</strong>. There is no key to copy.</li>
              <li>For the floating icon, tap <strong>Turn on the floating icon</strong> there and switch on <strong>Video Library floating icon</strong> in Accessibility. If Android says "Restricted setting": Settings, Apps, Video Library Saver, three dots, <strong>Allow restricted settings</strong>, then try again.</li>
              <li>Open TikTok, Instagram, Douyin, RedNote or another video app and tap the purple icon: save or download the copied link, add its creator to Competitors, or start auto scroll. Drag it anywhere; drop it on the ✕ to close it. Bring it back in Video Library Saver, or with the <strong>Floating icon</strong> tile.</li>
              <li>Or tap Share in any of those apps: <strong>Video Library</strong> saves at once, <strong>Download video</strong> puts the file in your gallery, and <strong>Add to Competitors</strong> follows the creator.</li>
              <li>Optional: pull down Quick Settings, tap the pencil, and drag the <strong>Save link</strong> and <strong>Floating icon</strong> tiles up.</li>
            </ol>
            <p className="faint small">From 2027, Google plans to check app developers before sideloaded apps install, region by region; a free account covers a small group of devices. If the app stops installing, the web app above still works.</p>
          </section>
        </div>
      )}

      {tab === 'telegram' && (
        <section className="card stack">
          <h2>Telegram bot (any phone)</h2>
          <ol className="steps">
            <li>In <button className="link-btn" onClick={() => go('settings')}>Settings</button>, tap Link Telegram and send the code to the bot.</li>
            <li>Then send or share any video link to the bot. It saves it and shows tag buttons to tap.</li>
          </ol>
        </section>
      )}
    </div>
  );
}
