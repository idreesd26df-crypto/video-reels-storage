package app.videolibrary.saver;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;

/** Opened by the Quick Settings tile or the "Save copied link" shortcut. Android lets only the app on screen read
 *  the clipboard, so it reads once it has focus, saves, and closes. */
public class ClipboardActivity extends Activity {
  /** From the floating icon: download the copied link instead of saving it. */
  static final String EXTRA_DOWNLOAD = "download";
  /** From the floating icon: add the creator behind the copied link to Competitors. */
  static final String EXTRA_COMPETITOR = "competitor";
  private boolean done;

  @Override public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (!hasFocus || done) return;
    done = true;
    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
    ClipData clip = cm == null ? null : cm.getPrimaryClip();
    CharSequence text = clip != null && clip.getItemCount() > 0 ? clip.getItemAt(0).coerceToText(this) : null;
    final String copied = text == null ? "" : text.toString();
    if (getIntent().getBooleanExtra(EXTRA_DOWNLOAD, false)) { startActivity(new Intent(this, GrabActivity.class).putExtra(GrabActivity.EXTRA_LINK, copied)); finish(); return; }
    if (getIntent().getBooleanExtra(EXTRA_COMPETITOR, false)) { startActivity(new Intent(this, CompetitorActivity.class).putExtra(CompetitorActivity.EXTRA_LINK, copied)); finish(); return; }
    final Activity self = this;
    Toast.makeText(this, "Saving the copied link…", Toast.LENGTH_SHORT).show();
    new Thread(new Runnable() {
      public void run() {
        final String answer = Saver.save(self, copied, "android");
        runOnUiThread(new Runnable() { public void run() { Toast.makeText(getApplicationContext(), answer, Toast.LENGTH_LONG).show(); finish(); } });
      }
    }).start();
  }
}
