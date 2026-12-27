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
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Settings screen: the save key from the web app (Settings, Save keys), and the last saves made on this phone. */
public class MainActivity extends Activity {
  private LinearLayout recentBox;
  private int pad;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    final SharedPreferences prefs = Saver.prefs(this);
    pad = (int) (20 * getResources().getDisplayMetrics().density);
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setPadding(pad, pad, pad, pad);

    final boolean builtIn = Connection.hasBuiltIn();
    TextView intro = new TextView(this);
    intro.setText("Share any TikTok, Instagram or YouTube video to \"Video Library\" and it goes straight to your library's Inbox.\n\n"
        + "In the web app open Settings, Save keys, tap Make a key, then paste the key here.");
    intro.setTextSize(16);
    box.addView(intro);

    // The save address comes from the library built into this app; only the save key is pasted
    final EditText key = field("Save key (vlk_…)", prefs.getString("key", ""), true);
    box.addView(key);

    final TextView status = new TextView(this);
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
        prefs.edit().putString("address", a).putString("key", k).apply();
        status.setText("Saved. Share a video to Video Library, or use the Save link tile.");
        Toast.makeText(MainActivity.this, "Settings saved", Toast.LENGTH_SHORT).show();
      }
    });
    box.addView(save);
    box.addView(status);

    TextView tile = new TextView(this);
    tile.setText("Save without the Share menu: pull down Quick Settings, tap the pencil, and drag the \"Save link\" tile up. "
        + "Then copy a video's link anywhere and tap the tile. You can also long-press this app's icon and pick \"Save copied link\".");
    tile.setPadding(0, pad, 0, 0);
    box.addView(tile);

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

  /** Opening the app also sends any saves kept on the phone. */
  @Override protected void onResume() {
    super.onResume();
    renderRecent();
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
