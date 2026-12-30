package app.videolibrary.saver;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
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

/** The app's own screen: connecting it to your library, the last saves made on this phone, and the floating icon's settings. */
public class MainActivity extends Activity {
  static final String LIBRARY_URL = "https://reels-video-library.pages.dev/";
  private static final String NOT_CONNECTED = "Your library opens; press Connect there. Nothing to copy or type.";
  private LinearLayout recentBox;
  private int pad;
  private TextView accountLine;
  private Button connect, haveKey, disconnect;
  private LinearLayout keyRow;
  private EditText keyField;
  private TextView statusLine;
  private Button helperButton, helperOff;
  private TextView helperLine;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    final SharedPreferences prefs = Saver.prefs(this);
    pad = (int) (20 * getResources().getDisplayMetrics().density);
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setPadding(pad * 4 / 5, pad, pad * 4 / 5, pad);
    TextView name = new TextView(this);
    name.setText(R.string.app_name);
    name.setTextSize(24);
    name.setTextColor(getColor(R.color.text));
    name.setTypeface(Typeface.DEFAULT_BOLD);
    name.setPadding(pad / 4, 0, 0, pad / 4);
    box.addView(name);
    LinearLayout page = box;

    box = card(page, "Your library");
    final boolean builtIn = Connection.hasBuiltIn();
    Button library = soft();
    library.setText("Open your library");
    library.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(LIBRARY_URL))); }
        catch (Exception e) { Toast.makeText(MainActivity.this, "No browser found on this phone", Toast.LENGTH_SHORT).show(); }
      }
    });
    // Whose library this phone saves to
    accountLine = words("");
    accountLine.setTextColor(getColor(R.color.text));
    accountLine.setTypeface(Typeface.DEFAULT_BOLD);
    box.addView(accountLine);
    statusLine = words("");
    statusLine.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    box.addView(statusLine);

    // No saved connection yet: fetch the built-in library's public connection once (background thread) and keep it on the phone
    if (builtIn && !Connection.saved(prefs)) {
      new Thread(new Runnable() {
        public void run() {
          String[] c = Connection.fetch(BuildValues.CONFIG_URL, BuildValues.SUPABASE_URL, 6000);
          if (c != null) Connection.save(prefs, c); // offline or not configured yet: saving still works with the save key
        }
      }).start();
    }
    KeyBox.lockOld(prefs);
    connect = new Button(this);
    connect.setText("Connect this phone");
    connect.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        try { startActivity(ConnectActivity.start(MainActivity.this)); statusLine.setText("Press Connect in your library to finish."); }
        catch (Exception e) { statusLine.setText("No browser found on this phone."); }
      }
    });
    box.addView(connect, below());
    box.addView(library, below());

    // For a key made by hand in the web app
    haveKey = new Button(this, null, android.R.attr.borderlessButtonStyle);
    haveKey.setText("I have a save key");
    box.addView(haveKey);
    keyRow = new LinearLayout(this);
    keyRow.setGravity(Gravity.CENTER_VERTICAL);
    keyField = field("Save key (vlk_…)", "", true);
    keyField.setId(R.id.key);
    keyRow.addView(keyField, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
    Button paste = soft();
    paste.setText("Paste");
    paste.setContentDescription("Paste the save key");
    paste.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { pasteKey(); } });
    LinearLayout.LayoutParams beside = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    beside.setMarginStart(pad / 2);
    keyRow.addView(paste, beside);
    keyRow.setVisibility(View.GONE);
    box.addView(keyRow, below());
    haveKey.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { haveKey.setVisibility(View.GONE); keyRow.setVisibility(View.VISIBLE); } });

    disconnect = new Button(this, null, android.R.attr.borderlessButtonStyle);
    disconnect.setText("Disconnect");
    disconnect.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { askDisconnect(); } });
    box.addView(disconnect);
    statusLine.setText(!builtIn ? "This build has no library address." : Saver.configured(this) ? "Ready. Share a video to Video Library." : NOT_CONNECTED);
    renderAccount();

    // The last saves from this phone, with how each went
    recentBox = card(page, null);
    renderRecent();

    addHelper(page);

    box = card(page, "How to save a video");
    box.addView(words("In a video app tap Share, then pick one:\n\u2022 Video Library: saves it to your Inbox\n\u2022 Download video: puts the file in your gallery\n\u2022 Add to Competitors: adds its creator\n\n"
        + "Works with " + Sites.NAMES + ". Downloads don't work for YouTube and Snapchat: they don't give out their files here."));
    TextView tile = words("Without the Share menu: pull down Quick Settings, tap the pencil and drag the \"Save link\" and \"Floating icon\" tiles up. For Save link, copy a video's link first, then tap the tile.");
    box.addView(tile, below());

    ScrollView scroll = new ScrollView(this);
    scroll.addView(page);
    setContentView(scroll);
  }

  /** The floating icon: its switch (Android keeps it in Accessibility), auto scroll's times, and the download quality. */
  private void addHelper(LinearLayout page) {
    final SharedPreferences prefs = Saver.prefs(this);
    LinearLayout box = card(page, "Floating icon");
    helperLine = words("");
    box.addView(helperLine);
    helperButton = new Button(this);
    helperButton.setOnClickListener(new View.OnClickListener() { public void onClick(View v) {
      if (!HelperService.isOn(MainActivity.this)) { explainHelper(); return; }
      prefs.edit().putBoolean("iconOff", !prefs.getBoolean("iconOff", false)).apply();
      renderHelper();
    } });
    box.addView(helperButton, below());
    helperOff = new Button(this, null, android.R.attr.borderlessButtonStyle);
    helperOff.setText("Turn off in phone settings");
    helperOff.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { openAccessibility(); } });
    box.addView(helperOff);
    renderHelper();

    box = card(page, "Auto scroll");
    box.addView(words("Seconds to stay on each video, one after the other. 2, 4, 5, 3 means: first video 2 seconds, second 4, and so on."));
    final EditText times = field("2, 4, 5, 3", prefs.getString("times", Pace.DEFAULT), false);
    times.setId(R.id.times);
    times.setInputType(InputType.TYPE_CLASS_PHONE); // digits, commas and spaces
    times.setContentDescription("Seconds for each video");
    box.addView(times, below());
    final CheckBox mix = new CheckBox(this);
    mix.setId(R.id.mix);
    mix.setMinHeight(pad * 12 / 5);
    mix.setText("Mix the order each round");
    mix.setChecked(prefs.getBoolean("shuffle", false));
    box.addView(mix);
    int stop = prefs.getInt("limit", 0);
    final EditText limit = field("Never: type a number to stop by itself", stop > 0 ? String.valueOf(stop) : "", false);
    limit.setId(R.id.limit);
    limit.setInputType(InputType.TYPE_CLASS_NUMBER);
    limit.setContentDescription("Stop after this many videos");
    box.addView(words("Stop after this many videos"), below());
    box.addView(limit, below());
    Button keep = soft();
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
    box.addView(keep, below());

    box = card(page, "Download quality");
    final int[] sizes = { 0, 720, 540 };
    RadioGroup group = new RadioGroup(this);
    int now = prefs.getInt("quality", 0);
    for (int i = 0; i < sizes.length; i++) {
      RadioButton b = new RadioButton(this);
      b.setId(i + 1);
      b.setMinHeight(pad * 12 / 5);
      b.setText(i == 0 ? "Best the site has (up to 1080p)" : i == 1 ? "720p, smaller file" : "540p, smallest file");
      group.addView(b);
      if (sizes[i] == now) group.check(i + 1);
    }
    group.setOnCheckedChangeListener(new RadioGroup.OnCheckedChangeListener() {
      public void onCheckedChanged(RadioGroup g, int id) { if (id >= 1 && id <= sizes.length) prefs.edit().putInt("quality", sizes[id - 1]).apply(); }
    });
    box.addView(group);
  }
  /** One rounded block of the page, with its title. */
  private LinearLayout card(LinearLayout page, String title) {
    LinearLayout c = new LinearLayout(this);
    c.setOrientation(LinearLayout.VERTICAL);
    c.setBackgroundResource(R.drawable.card);
    int in = pad * 4 / 5;
    c.setPadding(in, in, in, in);
    LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    at.topMargin = pad * 3 / 5;
    page.addView(c, at);
    if (title != null) c.addView(heading(title));
    return c;
  }
  private TextView heading(String text) {
    TextView t = new TextView(this);
    t.setText(text);
    t.setTextSize(18);
    t.setTextColor(getColor(R.color.text));
    t.setTypeface(Typeface.DEFAULT_BOLD);
    if (android.os.Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true);
    return t;
  }
  private TextView words(String text) {
    TextView t = new TextView(this);
    t.setText(text);
    t.setTextSize(15);
    t.setTextColor(getColor(R.color.quiet));
    t.setLineSpacing(0, 1.15f);
    t.setPadding(0, pad / 5, 0, 0);
    return t;
  }
  private Button soft() {
    Button b = new Button(this);
    b.setBackgroundResource(R.drawable.button_soft);
    b.setTextColor(getColor(R.color.on_soft));
    return b;
  }
  private LinearLayout.LayoutParams below() {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    p.topMargin = pad * 3 / 5;
    return p;
  }
  private void renderHelper() {
    if (helperLine == null) return;
    boolean on = HelperService.isOn(this), shown = on && !Saver.prefs(this).getBoolean("iconOff", false);
    helperLine.setText(shown ? "On. Open TikTok, Instagram or another video app and tap the purple icon. Drag it anywhere, or down onto the ✕ to close it."
        : on ? "Closed. Bring it back here, or with the \"Floating icon\" tile in Quick Settings." : "A small icon over TikTok, Instagram and the other video apps: save, download, or let it scroll for you.");
    helperButton.setText(shown ? "Close the icon" : on ? "Show the icon" : "Turn on");
    helperButton.setBackgroundResource(shown ? R.drawable.button_soft : R.drawable.button);
    helperButton.setTextColor(getColor(shown ? R.color.on_soft : R.color.on_accent));
    helperOff.setVisibility(on ? View.VISIBLE : View.GONE);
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

  private void pasteKey() {
    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
    ClipData clip = cm.getPrimaryClip();
    CharSequence t = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getText();
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("vlk_[0-9a-f]{48}(?![0-9a-f])").matcher(keyField.length() > 0 ? keyField.getText() : t == null ? "" : t);
    if (!m.find()) { statusLine.setText("No save key was copied. In your library open Settings, Save keys, tap Make a key and copy it."); return; }
    if (keyField.length() == 0 && android.os.Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip(); // no other app reads it there
    useKey(m.group(), false);
  }

  /** Takes a new key, handed over by Connect or pasted. */
  private void useKey(final String key, final boolean byConnect) {
    final SharedPreferences prefs = Saver.prefs(this);
    if (!Saver.validAddress(Saver.address(prefs))) { statusLine.setText("This build has no library address."); return; }
    String old = KeyBox.get(prefs);
    // Another account's key: saves still waiting would otherwise go out with it, into the wrong library
    int waiting = Saver.outbox(this).size();
    if (!old.isEmpty() && !old.equals(key) && waiting > 0) {
      confirm("Use the new connection?", waiting + (waiting == 1 ? " save is" : " saves are") + " still waiting to send with the old one. "
          + "They are removed so they don't go into the other library.", "Use the new one", new Runnable() { public void run() { storeKey(key, byConnect); } });
      return;
    }
    storeKey(key, byConnect);
  }

  /** Keeps the key, then asks the library whose it is (shown as "Connected as …"). */
  private void storeKey(String key, boolean byConnect) {
    SharedPreferences prefs = Saver.prefs(this);
    if (!key.equals(KeyBox.get(prefs))) Saver.removeKey(this);
    KeyBox.set(prefs, key);
    prefs.edit().putBoolean("byConnect", byConnect).apply();
    keyField.setText("");
    statusLine.setText("Ready. Share a video to Video Library.");
    Toast.makeText(this, "Connected", Toast.LENGTH_SHORT).show();
    renderAccount();
    renderRecent();
    checkAccount();
  }

  private void askDisconnect() {
    final SharedPreferences prefs = Saver.prefs(this);
    final boolean own = prefs.getBoolean("byConnect", false);
    int waiting = Saver.outbox(this).size();
    String more = waiting > 0 ? " " + waiting + (waiting == 1 ? " save still waiting to send is" : " saves still waiting to send are") + " removed too." : "";
    confirm("Disconnect this phone?", "It stops saving to your library until you connect it again. Videos already saved stay there; the list of recent saves here is cleared." + more, "Disconnect", new Runnable() {
      public void run() {
        final String address = Saver.address(prefs), key = KeyBox.get(prefs);
        Saver.removeKey(MainActivity.this);
        statusLine.setText(own ? "Disconnected." : "Disconnected. To stop this key everywhere, cancel it in your library: Settings, Save keys.");
        renderAccount(); renderRecent();
        if (own) new Thread(new Runnable() {
          public void run() {
            if (!Saver.cancelKey(address, key)) runOnUiThread(new Runnable() { public void run() { statusLine.setText("Disconnected here. The library couldn't be reached: cancel \"Android phone\" there too, in Settings, Save keys."); } });
          }
        }).start();
      }
    });
  }

  /** "Connected as …" (known from the last check) and Disconnect once connected; Connect before that. */
  private void renderAccount() {
    if (accountLine == null) return;
    SharedPreferences p = Saver.prefs(this);
    boolean has = Saver.validKey(KeyBox.get(p));
    String who = Saver.account(p);
    accountLine.setVisibility(has ? View.VISIBLE : View.GONE);
    accountLine.setText(who.isEmpty() ? "Connected. Checking whose library it is…" : who);
    disconnect.setVisibility(has ? View.VISIBLE : View.GONE);
    connect.setVisibility(has ? View.GONE : View.VISIBLE);
    if (has) keyRow.setVisibility(View.GONE);
    haveKey.setVisibility(has || keyRow.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE);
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
            if (r.status == 401) { accountLine.setText("This connection was cancelled in the library. Connect again."); connect.setVisibility(View.VISIBLE); }
            else if (!r.sent() && Saver.account(Saver.prefs(self)).isEmpty()) accountLine.setText("Connected. Couldn't check whose library it is right now.");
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
    if (ConnectActivity.offered != null) { String key = ConnectActivity.offered; ConnectActivity.offered = null; useKey(key, true); }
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
    recentBox.setVisibility(items.isEmpty() ? View.GONE : View.VISIBLE);
    if (items.isEmpty()) return;
    LinearLayout head = new LinearLayout(this);
    head.setOrientation(LinearLayout.HORIZONTAL);
    head.setGravity(Gravity.CENTER_VERTICAL);
    head.addView(heading("Recent saves"), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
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
    e.setBackgroundResource(R.drawable.field);
    e.setTextSize(16);
    e.setPadding(pad * 3 / 5, 0, pad * 3 / 5, 0);
    e.setHint(hint);
    e.setText(value);
    e.setSingleLine(true);
    e.setInputType(secret ? (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD) : InputType.TYPE_CLASS_TEXT);
    e.setMinHeight(pad * 12 / 5); // after the single line, which resets it
    e.setTypeface(Typeface.DEFAULT); // a password field is typewriter text otherwise
    return e;
  }
}
