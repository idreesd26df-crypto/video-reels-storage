package app.videolibrary.saver;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.view.Gravity;
import java.util.List;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Settings screen: the save key from the web app (Settings, Save keys), and the last saves made on this phone. */
public class MainActivity extends Activity {
  static final String LIBRARY_URL = "https://reels-video-library.pages.dev/";
  private LinearLayout recentBox;
  private int pad;
  private TextView accountLine;
  private Button removeKey;
  private EditText keyField;
  private TextView statusLine;
  private Button helperButton;
  private TextView helperLine;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    final SharedPreferences prefs = Saver.prefs(this);
    pad = (int) (20 * getResources().getDisplayMetrics().density);
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setPadding(pad, pad, pad, pad);

    final boolean builtIn = Connection.hasBuiltIn();
    TextView intro = new TextView(this);
    intro.setText("Share a video to \"Video Library\" and it goes straight to your library's Inbox. \"Download video\" and \"Add to Competitors\" are in the Share menu too.\n\nWorks with " + Sites.NAMES + ".\n\n"
        + "In the web app open Settings, Save keys, tap Make a key, then paste the key here.");
    intro.setTextSize(16);
    box.addView(intro);
    Button library = new Button(this);
    library.setText("Open your library");
    library.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(LIBRARY_URL))); }
        catch (Exception e) { Toast.makeText(MainActivity.this, "No browser found on this phone", Toast.LENGTH_SHORT).show(); }
      }
    });
    box.addView(library);

    // The save address comes from the library built into this app; only the save key is pasted
    final EditText key = field("Save key (vlk_…)", prefs.getString("key", ""), true);
    keyField = key;
    box.addView(key);

    // Whose library this key saves to, and how to use another account's key instead
    accountLine = new TextView(this);
    accountLine.setPadding(0, pad / 2, 0, 0);
    accountLine.setTextSize(15);
    box.addView(accountLine);

    final TextView status = new TextView(this);
    statusLine = status;
    status.setPadding(0, pad / 2, 0, pad / 2);
    status.setText(!builtIn ? "This build has no library address." : Saver.configured(this) ? "Ready. Share a video to Video Library." : "Paste your save key to finish.");

    // No saved connection yet: fetch the built-in library's public connection once (background thread) and keep it on the phone
    if (builtIn && !Connection.saved(prefs)) {
      new Thread(new Runnable() {
        public void run() {
          String[] c = Connection.fetch(BuildValues.CONFIG_URL, BuildValues.SUPABASE_URL, 6000);
          if (c != null) Connection.save(prefs, c); // offline or not configured yet: saving still works with the save key
        }
      }).start();
    }
    Button save = new Button(this);
    save.setText("Save settings");
    save.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        String a = Saver.address(prefs), k = key.getText().toString().trim();
        if (!Saver.validAddress(a)) { status.setText("This build has no library address."); return; }
        if (!Saver.validKey(k)) { status.setText("The save key starts with vlk_ followed by 48 letters and digits."); return; }
        final String old = prefs.getString("key", "");
        final String addr = a, newKey = k;
        // Another account's key: saves still waiting would otherwise go out with it, into the wrong library
        int waiting = Saver.outbox(MainActivity.this).size();
        if (!old.isEmpty() && !old.equals(k) && waiting > 0) {
          confirm("Use the new save key?", waiting + (waiting == 1 ? " save is" : " saves are") + " still waiting to send with the old key. "
              + "They are removed so they don't go into the new key's library.", "Use new key", new Runnable() {
            public void run() { Saver.removeKey(MainActivity.this); storeKey(prefs, addr, newKey); }
          });
          return;
        }
        if (!old.equals(k)) { prefs.edit().remove("recent").apply(); renderRecent(); }
        storeKey(prefs, addr, newKey);
      }
    });
    box.addView(save);

    removeKey = new Button(this, null, android.R.attr.borderlessButtonStyle);
    removeKey.setText("Remove save key");
    removeKey.setContentDescription("Remove save key, to use another account's key");
    removeKey.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        int waiting = Saver.outbox(MainActivity.this).size();
        String more = waiting > 0 ? " " + waiting + (waiting == 1 ? " save still waiting to send is" : " saves still waiting to send are") + " removed too." : "";
        confirm("Remove the save key?", "This phone stops saving to that account until you paste a key again. Recent saves are cleared." + more,
            "Remove", new Runnable() {
          public void run() {
            Saver.removeKey(MainActivity.this);
            keyField.setText("");
            statusLine.setText("Save key removed. Paste another account's key from its web app (Settings, Save keys) to save there.");
            renderAccount(); renderRecent();
          }
        });
      }
    });
    box.addView(removeKey);
    box.addView(status);
    renderAccount();

    TextView tile = new TextView(this);
    tile.setText("Save without the Share menu: pull down Quick Settings, tap the pencil, and drag the \"Save link\" tile up. "
        + "Then copy a video's link anywhere and tap the tile. You can also long-press this app's icon and pick \"Save copied link\".");
    tile.setPadding(0, pad, 0, 0);
    box.addView(tile);

    addHelper(box);

    // The last saves from this phone, with how each went
    recentBox = new LinearLayout(this);
    recentBox.setOrientation(LinearLayout.VERTICAL);
    recentBox.setPadding(0, pad, 0, 0);
    box.addView(recentBox);
    renderRecent();

    ScrollView scroll = new ScrollView(this);
    scroll.addView(box);
    setContentView(scroll);
  }

  /** The floating icon: its switch (Android keeps it in Accessibility), auto scroll's times, and the download quality. */
  private void addHelper(LinearLayout box) {
    final SharedPreferences prefs = Saver.prefs(this);
    TextView title = heading("Floating icon");
    box.addView(title);
    helperLine = new TextView(this);
    box.addView(helperLine);
    helperButton = new Button(this);
    helperButton.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { if (HelperService.isOn(MainActivity.this)) openAccessibility(); else explainHelper(); } });
    box.addView(helperButton);
    renderHelper();

    box.addView(heading("Auto scroll"));
    TextView about = new TextView(this);
    about.setText("Seconds to stay on each video, one after the other. 2, 4, 5, 3 means: first video 2 seconds, second 4, and so on.");
    box.addView(about);
    final EditText times = field("2, 4, 5, 3", prefs.getString("times", Pace.DEFAULT), false);
    times.setContentDescription("Seconds for each video");
    box.addView(times);
    final CheckBox mix = new CheckBox(this);
    mix.setText("Mix the order each round (off: repeat the same order)");
    mix.setChecked(prefs.getBoolean("shuffle", false));
    box.addView(mix);
    int stop = prefs.getInt("limit", 0);
    final EditText limit = field("Stop after this many videos (empty: go on)", stop > 0 ? String.valueOf(stop) : "", false);
    limit.setInputType(InputType.TYPE_CLASS_NUMBER);
    box.addView(limit);
    Button keep = new Button(this);
    keep.setText("Save scroll times");
    keep.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        String t = Pace.text(Pace.parse(times.getText().toString()));
        int n = Pace.limit(limit.getText().toString());
        prefs.edit().putString("times", t).putBoolean("shuffle", mix.isChecked()).putInt("limit", n).apply();
        times.setText(t);
        limit.setText(n > 0 ? String.valueOf(n) : "");
        Toast.makeText(MainActivity.this, "Scroll times saved", Toast.LENGTH_SHORT).show();
      }
    });
    box.addView(keep);

    box.addView(heading("Download quality"));
    final int[] sizes = { 0, 720, 540 };
    RadioGroup group = new RadioGroup(this);
    int now = prefs.getInt("quality", 0);
    for (int i = 0; i < sizes.length; i++) {
      RadioButton b = new RadioButton(this);
      b.setId(i + 1);
      b.setText(i == 0 ? "Best the site has (up to 1080p)" : i == 1 ? "720p, smaller file" : "540p, smallest file");
      group.addView(b);
      if (sizes[i] == now) group.check(i + 1);
    }
    group.setOnCheckedChangeListener(new RadioGroup.OnCheckedChangeListener() {
      public void onCheckedChanged(RadioGroup g, int id) { if (id >= 1 && id <= sizes.length) prefs.edit().putInt("quality", sizes[id - 1]).apply(); }
    });
    box.addView(group);
  }
  private TextView heading(String text) {
    TextView t = new TextView(this);
    t.setText(text);
    t.setTextSize(18);
    t.setTypeface(Typeface.DEFAULT_BOLD);
    t.setPadding(0, pad, 0, pad / 4);
    return t;
  }
  private void renderHelper() {
    if (helperLine == null) return;
    boolean on = HelperService.isOn(this);
    helperLine.setText(on ? "On. Open TikTok, Instagram or another video app and tap the purple icon." : "A small icon over TikTok, Instagram and the other video apps: save, download, or let it scroll for you.");
    helperButton.setText(on ? "Turn off" : "Turn on");
  }
  private void explainHelper() {
    confirm("Turn on the floating icon", "Android keeps this switch in its Accessibility settings, because the icon swipes to the next video for you.\n\n"
        + "It sees which app is open, to show the icon only over the video apps. It can't read your screen, messages or what you type, and it scrolls only after you press Start.\n\n"
        + "On the next screen: Installed (or Downloaded) apps, then Video Library floating icon, then turn it on.\n\n"
        + "If the switch is grey (\"Restricted setting\"): open the phone's Settings, Apps, Video Library Saver, tap the three dots at the top, then Allow restricted settings, and try again.",
        "Open settings", new Runnable() { public void run() { openAccessibility(); } });
  }
  private void openAccessibility() {
    try { startActivity(new Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS)); }
    catch (Exception e) { Toast.makeText(this, "Open the phone's Settings, then Accessibility", Toast.LENGTH_LONG).show(); }
  }

  /** Saves the key, then asks the library whose it is (shown as "Connected as …"). */
  private void storeKey(SharedPreferences prefs, String address, String key) {
    prefs.edit().putString("address", address).putString("key", key).apply();
    statusLine.setText("Saved. Share a video to Video Library, or use the Save link tile.");
    Toast.makeText(this, "Settings saved", Toast.LENGTH_SHORT).show();
    renderAccount();
    checkAccount();
  }

  /** "Connected as …" (known from the last check) and the Remove button, once a key is saved. */
  private void renderAccount() {
    if (accountLine == null) return;
    SharedPreferences p = Saver.prefs(this);
    boolean has = Saver.validKey(p.getString("key", ""));
    String who = Saver.account(p);
    accountLine.setVisibility(has ? View.VISIBLE : View.GONE);
    accountLine.setText(who.isEmpty() ? "Save key added. Checking whose it is…" : who);
    removeKey.setVisibility(has ? View.VISIBLE : View.GONE);
  }

  /** Asks the library whose key this is (background thread), then shows it. Offline it keeps the last answer. */
  private void checkAccount() {
    if (!Saver.configured(this)) return;
    final Activity self = this;
    new Thread(new Runnable() {
      public void run() {
        final Outbox.Result r = Saver.checkKey(self);
        runOnUiThread(new Runnable() {
          public void run() {
            renderAccount();
            if (r.status == 401) accountLine.setText("This save key no longer works (it was cancelled or mistyped). Make a new one in the web app, Settings, Save keys.");
            else if (!r.sent() && Saver.account(Saver.prefs(self)).isEmpty()) accountLine.setText("Save key added. Couldn't check whose it is right now.");
          }
        });
      }
    }).start();
  }

  private void confirm(String title, String message, String yes, final Runnable then) {
    new android.app.AlertDialog.Builder(this).setTitle(title).setMessage(message)
        .setPositiveButton(yes, new android.content.DialogInterface.OnClickListener() { public void onClick(android.content.DialogInterface d, int w) { then.run(); } })
        .setNegativeButton("Cancel", null).show();
  }

  /** Opening the app also sends any saves kept on the phone. */
  @Override protected void onResume() {
    super.onResume();
    renderRecent();
    renderAccount();
    renderHelper();
    if (Saver.configured(this) && Saver.account(Saver.prefs(this)).isEmpty()) checkAccount();
    if (!Saver.configured(this) || Saver.outbox(this).size() == 0) return;
    final Activity self = this;
    new Thread(new Runnable() {
      public void run() {
        final Outbox.Summary s = Saver.flushQueued(self);
        runOnUiThread(new Runnable() {
          public void run() {
            String t = Saver.summaryText(s);
            if (s.left > 0) t = (t.isEmpty() ? "" : t + " ") + s.left + " still waiting for a connection.";
            if (!t.isEmpty()) Toast.makeText(self, t, Toast.LENGTH_LONG).show();
            renderRecent();
          }
        });
      }
    }).start();
  }

  /** "Recent saves": each link, how it went and when; tap one to open it. Empty until the first save. */
  private void renderRecent() {
    if (recentBox == null) return;
    recentBox.removeAllViews();
    final Recent recent = Saver.recent(this);
    List<Recent.Item> items = recent.list();
    if (items.isEmpty()) return;
    LinearLayout head = new LinearLayout(this);
    head.setOrientation(LinearLayout.HORIZONTAL);
    head.setGravity(Gravity.CENTER_VERTICAL);
    TextView title = new TextView(this);
    title.setText("Recent saves");
    title.setTextSize(18);
    title.setTypeface(Typeface.DEFAULT_BOLD);
    head.addView(title, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
    Button clear = new Button(this, null, android.R.attr.borderlessButtonStyle);
    clear.setText("Clear");
    clear.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { recent.clear(); renderRecent(); } });
    head.addView(clear);
    recentBox.addView(head);
    long now = System.currentTimeMillis();
    for (final Recent.Item it : items) {
      LinearLayout row = new LinearLayout(this);
      row.setOrientation(LinearLayout.VERTICAL);
      row.setPadding(0, pad / 3, 0, pad / 3);
      TextView link = new TextView(this);
      link.setText(Recent.shortLink(it.link));
      link.setTextSize(15);
      link.setSingleLine(true);
      link.setEllipsize(android.text.TextUtils.TruncateAt.END);
      row.addView(link);
      LinearLayout meta = new LinearLayout(this);
      meta.setOrientation(LinearLayout.HORIZONTAL);
      meta.setGravity(Gravity.CENTER_VERTICAL);
      TextView chip = new TextView(this);
      chip.setText(Recent.label(it.status));
      chip.setTextSize(12);
      chip.setTextColor(0xFFFFFFFF);
      chip.setPadding(pad / 2, pad / 8, pad / 2, pad / 8);
      GradientDrawable bg = new GradientDrawable();
      bg.setCornerRadius(pad);
      bg.setColor(Recent.WAITING.equals(it.status) ? 0xFFC27C0E : Recent.REFUSED.equals(it.status) ? 0xFFD64545 : Recent.EXISTS.equals(it.status) ? 0xFF6E56CF : 0xFF2E9D5B);
      chip.setBackground(bg);
      meta.addView(chip);
      TextView when = new TextView(this);
      String detail = Recent.REFUSED.equals(it.status) && !it.message.isEmpty() ? " · " + it.message : "";
      when.setText("  " + Recent.ago(it.at, now) + detail);
      when.setTextSize(12);
      when.setSingleLine(true);
      when.setEllipsize(android.text.TextUtils.TruncateAt.END);
      meta.addView(when);
      row.addView(meta);
      if (it.link.startsWith("https://")) {
        row.setClickable(true);
        row.setContentDescription(Recent.label(it.status) + ", " + Recent.shortLink(it.link) + ". Opens the video");
        row.setOnClickListener(new View.OnClickListener() {
          public void onClick(View v) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(it.link))); }
            catch (Exception e) { Toast.makeText(MainActivity.this, "No app can open this link", Toast.LENGTH_SHORT).show(); }
          }
        });
      }
      recentBox.addView(row);
    }
  }

  private EditText field(String hint, String value, boolean secret) {
    EditText e = new EditText(this);
    e.setHint(hint);
    e.setText(value);
    e.setSingleLine(true);
    e.setInputType(secret ? (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD) : InputType.TYPE_CLASS_TEXT);
    return e;
  }
}
