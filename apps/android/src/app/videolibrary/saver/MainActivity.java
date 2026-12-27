package app.videolibrary.saver;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Settings screen: the save key from the web app (Settings, Save keys). The save address is built in. */
public class MainActivity extends Activity {
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    final SharedPreferences prefs = Saver.prefs(this);
    int pad = (int) (20 * getResources().getDisplayMetrics().density);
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

    ScrollView scroll = new ScrollView(this);
    scroll.addView(box);
    setContentView(scroll);
  }

  /** Opening the app also sends any saves kept on the phone. */
  @Override protected void onResume() {
    super.onResume();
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
          }
        });
      }
    }).start();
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
