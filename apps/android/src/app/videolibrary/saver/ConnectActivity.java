package app.videolibrary.saver;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;
import java.security.SecureRandom;

/**
 * "Connect this phone": the app opens your library with a one-time code, you press Connect there, and the library hands a
 * new save key to this screen. A key is taken only with the code this app made in the last 15 minutes, and once: another
 * page or app can't slip in its own key (your saves would then go to its library).
 */
public class ConnectActivity extends Activity {
  static final int MINUTES = 15;
  /** The key just handed over, until the main screen takes it. Never written down unlocked. */
  static String offered;

  static Intent start(Context c) {
    byte[] b = new byte[16];
    new SecureRandom().nextBytes(b);
    StringBuilder code = new StringBuilder();
    for (byte x : b) code.append(String.format("%02x", x));
    Saver.prefs(c).edit().putString("connectCode", code.toString()).putLong("connectAt", System.currentTimeMillis()).apply();
    return new Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.LIBRARY_URL + "#/connect-phone/" + code));
  }

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    SharedPreferences p = Saver.prefs(this);
    String code = p.getString("connectCode", ""), got = getIntent().getStringExtra("code"), key = getIntent().getStringExtra("key");
    long age = System.currentTimeMillis() - p.getLong("connectAt", 0);
    if (!code.isEmpty() && code.equals(got) && age >= 0 && age < MINUTES * 60000L && Saver.validKey(key)) {
      p.edit().remove("connectCode").remove("connectAt").apply();
      offered = key;
    } else Toast.makeText(this, "Not connected. Press \"Connect this phone\" here and try again.", Toast.LENGTH_LONG).show();
    startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    finish();
  }
}
