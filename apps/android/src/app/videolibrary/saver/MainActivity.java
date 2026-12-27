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

/** Settings screen: the save address and save key from the web app (Settings, Save keys). */
public class MainActivity extends Activity {
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    final SharedPreferences prefs = Saver.prefs(this);
    int pad = (int) (20 * getResources().getDisplayMetrics().density);
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setPadding(pad, pad, pad, pad);

    final boolean builtIn = Connection.hasBuiltIn();
    final String builtInAddress = builtIn ? Connection.saveAddress(BuildValues.SUPABASE_URL) : "";
    TextView intro = new TextView(this);
    intro.setText("Share any TikTok, Instagram or YouTube video to \"Video Library\" and it goes straight to your library's Inbox.\n\n"
        + (builtIn
            ? "The save address is filled in for you. In the web app open Settings, Save keys, tap Make a key, then paste the key here."
            : "In the web app open Settings, Save keys, tap Make a key, then copy the save address and the key here."));
    intro.setTextSize(16);
    box.addView(intro);

    String savedAddress = prefs.getString("address", "");
    // First run: the built-in library's save address, so only the save key needs pasting (still editable)
    final EditText address = field("Save address (https://…/functions/v1/quick-save)", savedAddress.isEmpty() ? builtInAddress : savedAddress, false);
    final EditText key = field("Save key (vlk_…)", prefs.getString("key", ""), true);
    box.addView(address);
    box.addView(key);

    final TextView status = new TextView(this);
    status.setPadding(0, pad / 2, 0, pad / 2);
    status.setText(Saver.configured(this) ? "Ready. Share a video to Video Library." : builtIn ? "Paste your save key to finish." : "Not set up yet.");

    // No saved settings yet: fetch the built-in library's connection once (background thread) and keep it on the phone
    if (builtIn && !Saver.configured(this) && !Connection.saved(prefs)) {
      new Thread(new Runnable() {
        public void run() {
          final String[] c = Connection.fetch(BuildValues.CONFIG_URL, BuildValues.SUPABASE_URL, 6000);
          if (c == null) return; // offline or not configured yet: the built-in address is already filled in
          Connection.save(prefs, c);
          runOnUiThread(new Runnable() {
            public void run() {
              if (isFinishing()) return;
              String now = address.getText().toString().trim();
              if (now.isEmpty() || now.equals(builtInAddress)) address.setText(Connection.saveAddress(c[0]));
            }
          });
        }
      }).start();
    }
    Button save = new Button(this);
    save.setText("Save settings");
    save.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        String a = address.getText().toString().trim(), k = key.getText().toString().trim();
        if (a.endsWith("?format=text")) a = a.substring(0, a.length() - 12);
        if (!Saver.validAddress(a)) { status.setText("The save address should look like https://abcd.supabase.co/functions/v1/quick-save"); return; }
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

  private EditText field(String hint, String value, boolean secret) {
    EditText e = new EditText(this);
    e.setHint(hint);
    e.setText(value);
    e.setSingleLine(true);
    e.setInputType(secret ? (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD) : (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI));
    return e;
  }
}
